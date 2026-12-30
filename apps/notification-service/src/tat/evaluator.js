'use strict'

const { Op } = require('sequelize')
const { sequelize, TatReminderRule, TatReminderEvent, TatReminderRun } = require('../models')
const { dispatch } = require('../services/notification.service')
const { sendLoggedDirectEmail } = require('../services/emailService')
const { config } = require('../config')
const { getSource, fetchCandidates, fetchRecordStates } = require('./sources')
const { resolveRecipients } = require('./recipients')
const { baseDedupeKey, eventBaseKey, selectDedupeKey } = require('./dedupe')
const {
  startOfDay,
  toDateKey,
  addDays,
  addDuration,
  diffDays,
  reminderDate,
  formatDate,
  renderTemplate,
  pluralizeStep,
} = require('./utils')

const LOCK_KEY = 742001
const ACTIVE_STATUSES = ['pending', 'sent', 'acknowledged', 'failed']
const MAX_DELIVERY_ATTEMPTS = 5
const DEFAULT_FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000'

function computeDue(source, rule, record) {
  const dueField = rule.dueField || source.defaultDueField
  const startField = rule.startField || source.defaultStartField
  if (rule.dueField) return startOfDay(record.dueRaw)
  const start = startOfDay(record.startRaw)
  if (!start || rule.durationValue === null || rule.durationValue === undefined) return null
  return startOfDay(addDuration(start, rule.durationValue, rule.durationUnit || 'days'))
}

function isClosed(rule, status) {
  const openStatuses = Array.isArray(rule.openStatuses) ? rule.openStatuses : []
  const closedStatuses = Array.isArray(rule.closedStatuses) ? rule.closedStatuses : []
  if (status === null || status === undefined) return openStatuses.length > 0
  if (closedStatuses.includes(status)) return true
  if (openStatuses.length && !openStatuses.includes(status)) return true
  return false
}

function templateContext(source, record, due, step, today) {
  const recordLabel = record.ref || record.label || source.label
  const daysRemaining = diffDays(due, today)
  return {
    recordLabel,
    sourceLabel: source.label,
    module: source.module,
    dueDate: formatDate(due),
    daysRemaining,
    stepLabel: step.label,
    stepLabelLower: pluralizeStep(step),
  }
}

function buildEventCopy(source, rule, record, due, step, today) {
  const context = templateContext(source, record, due, step, today)
  const fallbackSubject = `${source.label} • ${context.recordLabel} • ${step.label}`
  const fallbackBody = `${context.recordLabel} is ${context.stepLabelLower} (due ${context.dueDate}).`
  return {
    context,
    title: renderTemplate(rule.subjectTemplate, context) || fallbackSubject,
    body: renderTemplate(rule.bodyTemplate, context) || fallbackBody,
    link: source.link,
  }
}

async function resolveEvent(event, reason) {
  if (!ACTIVE_STATUSES.includes(event.status)) return false
  await event.update({ status: 'resolved', resolvedAt: new Date(), resolutionReason: reason })
  return true
}

async function evaluateRule(rule, run) {
  const source = getSource(rule.sourceKey)
  if (!source) return { recordsScanned: 0, eventsCreated: 0, eventsResolved: 0, errors: [] }

  const today = startOfDay(new Date())
  const lookback = Number(rule.lookbackDays) || 0
  const lookahead = Number(rule.lookaheadDays) || 30
  const steps = Array.isArray(rule.reminderSteps) ? rule.reminderSteps : []
  const maxStepDays = steps.reduce((max, step) => Math.max(max, Number(step.days) || 0), 0)
  const durationDays = (Number(rule.durationValue) || 0) * (rule.durationUnit === 'months' ? 31 : rule.durationUnit === 'weeks' ? 7 : 1)
  const windowStart = rule.dueField
    ? addDays(today, -lookback)
    : addDays(today, -lookback - Math.abs(durationDays) - maxStepDays)
  const windowEnd = rule.dueField
    ? addDays(today, lookahead)
    : addDays(today, lookahead + Math.abs(durationDays) + maxStepDays)

  const candidateById = new Map()
  try {
    const pageSize = 2000
    for (let offset = 0; ; offset += pageSize) {
      const page = await fetchCandidates(source, rule, toDateKey(windowStart), toDateKey(windowEnd), { limit: pageSize, offset })
      for (const candidate of page) candidateById.set(String(candidate.id), candidate)
      if (page.length < pageSize) break
    }
  } catch (err) {
    run.errors = [...(run.errors || []), `${rule.name}: ${err.message}`]
    return { recordsScanned: 0, eventsCreated: 0, eventsResolved: 0, errors: [err.message] }
  }
  const candidates = [...candidateById.values()]

  const allEvents = await TatReminderEvent.findAll({ where: { ruleId: rule.id }, paranoid: false })
  const activeEvents = allEvents.filter((event) => ACTIVE_STATUSES.includes(event.status))
  const existingKeys = new Set(allEvents.map((event) => event.dedupeKey))
  const eventsByBase = new Map()
  for (const event of allEvents) {
    const base = eventBaseKey(event)
    if (!base) continue
    if (!eventsByBase.has(base)) eventsByBase.set(base, [])
    eventsByBase.get(base).push(event)
  }
  const activeSourceIds = [...new Set(activeEvents.map((event) => String(event.sourceRecordId)))]
  const states = await fetchRecordStates(source, rule, [...new Set([...candidateById.keys(), ...activeSourceIds])])
  for (const [id, state] of states) candidateById.set(id, { ...candidateById.get(id), ...state })

  let eventsResolved = 0
  for (const event of activeEvents) {
    const state = states.get(String(event.sourceRecordId))
    if (!state) {
      if (await resolveEvent(event, 'source_deleted')) eventsResolved += 1
      continue
    }
    if (isClosed(rule, state.status)) {
      if (await resolveEvent(event, 'source_completed')) eventsResolved += 1
      continue
    }
    const due = computeDue(source, rule, state)
    if (!due) {
      if (await resolveEvent(event, 'due_date_removed')) eventsResolved += 1
      continue
    }
    if (toDateKey(due) !== toDateKey(event.dueAt)) {
      if (await resolveEvent(event, 'rescheduled')) eventsResolved += 1
      continue
    }
    const nextAssignee = state.assigneeId || null
    const nextPlant = state.plantId || null
    const nextRef = state.ref || event.recordLabel
    const metadata = {
      ...(event.metadata || {}),
      baseDedupeKey: event.metadata?.baseDedupeKey || eventBaseKey(event),
      assigneeId: nextAssignee,
      ref: nextRef || event.recordLabel,
      daysRemaining: diffDays(due, today),
    }
    const changes = {}
    if (String(event.plantId || '') !== String(nextPlant || '')) changes.plantId = nextPlant
    if (nextRef && nextRef !== event.recordLabel) {
      changes.recordLabel = nextRef
      const copy = buildEventCopy(
        source,
        rule,
        { ref: nextRef },
        due,
        { label: event.stepLabel || event.stepKey },
        today
      )
      changes.title = copy.title.slice(0, 300)
      if (copy.body) changes.body = copy.body.slice(0, 500)
    }
    if (
      String(event.metadata?.assigneeId || '') !== String(nextAssignee || '') ||
      event.metadata?.ref !== metadata.ref ||
      event.metadata?.baseDedupeKey !== metadata.baseDedupeKey ||
      event.metadata?.daysRemaining !== metadata.daysRemaining
    ) changes.metadata = metadata
    if (Object.keys(changes).length) await event.update(changes)
  }

  let eventsCreated = 0
  const errors = []
  for (const record of candidates) {
    if (isClosed(rule, record.status)) continue
    const due = computeDue(source, rule, record)
    if (!due) continue

    const eligible = steps
      .map((step) => ({ step, at: reminderDate(due, step) }))
      .filter((entry) => entry.at && startOfDay(entry.at) <= today)
      .sort((a, b) => a.at - b.at)
    if (!eligible.length) continue

    const chosen = eligible[eligible.length - 1]
    const base = baseDedupeKey(rule.id, source.key, String(record.id), chosen.step.key, toDateKey(due))
    const key = selectDedupeKey(base, eventsByBase.get(base) || [])
    if (!key || existingKeys.has(key)) continue

    for (const event of activeEvents) {
      if (String(event.sourceRecordId) !== String(record.id)) continue
      if (event.stepKey === chosen.step.key) continue
      if (await resolveEvent(event, 'superseded')) eventsResolved += 1
    }

    const copy = buildEventCopy(source, rule, record, due, chosen.step, today)
    const recipients = rule.recipients || {}
    try {
      const event = await TatReminderEvent.create({
        ruleId: rule.id,
        module: source.module,
        sourceKey: source.key,
        sourceRecordId: String(record.id),
        plantId: record.plantId || null,
        recordLabel: copy.context.recordLabel,
        dueAt: due,
        stepKey: chosen.step.key,
        stepLabel: chosen.step.label,
        severity: chosen.step.severity || 'warning',
        title: copy.title.slice(0, 300),
        body: copy.body.slice(0, 500),
        link: copy.link,
        status: 'pending',
        dedupeKey: key,
        channels: rule.channels || ['in_app'],
        delivery: { attempts: 0 },
        metadata: {
          baseDedupeKey: base,
          sourceLabel: source.label,
          ref: copy.context.recordLabel,
          assigneeId: record.assigneeId || null,
          daysRemaining: copy.context.daysRemaining,
          recipientRoles: Array.isArray(recipients.roles) ? recipients.roles : [],
          recipientUserIds: Array.isArray(recipients.users) ? recipients.users : [],
          includeAssignee: recipients.includeAssignee !== false,
        },
      })
      existingKeys.add(key)
      activeEvents.push(event)
      if (!eventsByBase.has(base)) eventsByBase.set(base, [])
      eventsByBase.get(base).push(event)
      eventsCreated += 1
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        existingKeys.add(key)
      } else {
        errors.push(`${source.label} ${record.ref || record.id}: ${err.message}`)
      }
    }
  }

  return { recordsScanned: candidates.length, eventsCreated, eventsResolved, errors }
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function emailHtml(event) {
  const link = event.link ? `${DEFAULT_FRONTEND_URL}${event.link}` : DEFAULT_FRONTEND_URL
  return `<div style="font-family:Arial,sans-serif;color:#1f2937;max-width:640px">
    <h2 style="margin:0 0 12px;font-size:18px">${escapeHtml(event.title)}</h2>
    <p style="margin:0 0 20px;line-height:1.5">${escapeHtml(event.body)}</p>
    <p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="background:#0f766e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Open record</a></p>
    <p style="font-size:12px;color:#6b7280">This is an automated TAT reminder from Aerospace ERP.</p>
  </div>`
}

async function dispatchEvent(event, rule) {
  const source = getSource(event.sourceKey)
  if (!source) {
    await resolveEvent(event, 'source_deleted')
    return { skipped: true, resolved: true }
  }
  if (!rule || rule.deletedAt || !rule.isActive) {
    await resolveEvent(event, (rule?.deletedAt || !rule) ? 'rule_deleted' : 'rule_deactivated')
    return { skipped: true, resolved: true }
  }

  const delivery = event.delivery && typeof event.delivery === 'object' ? event.delivery : {}
  const attempts = Number(delivery.attempts) || 0
  if (event.status === 'failed' && attempts >= MAX_DELIVERY_ATTEMPTS) {
    return { skipped: true, reason: 'retry_limit_reached' }
  }

  const recipients = await resolveRecipients(rule, source, {
    plantId: event.plantId,
    assigneeId: event.metadata?.assigneeId || null,
  })
  const channels = Array.isArray(event.channels) && event.channels.length ? event.channels : ['in_app']
  const errors = []
  const result = { attempts: attempts + 1, recipients: recipients.map((r) => ({ id: r.id, email: r.email })), channels: {} }

  if (!recipients.length) {
    await event.update({
      status: 'failed',
      lastError: 'No eligible recipients found for this module and plant',
      delivery: { ...result, errors: ['No eligible recipients'] },
    })
    return { skipped: true, failed: true }
  }

  let delivered = false
  if (channels.includes('in_app')) {
    try {
      const inApp = await dispatch({
        eventKey: 'tat_reminder',
        title: event.title,
        body: event.body,
        link: event.link,
        data: {
          tatEventId: event.id,
          module: event.module,
          sourceKey: event.sourceKey,
          sourceRecordId: event.sourceRecordId,
          dueAt: event.dueAt,
          severity: event.severity,
        },
        target: { userIds: recipients.map((r) => r.id) },
      })
      result.channels.inApp = inApp
      if (!inApp.skipped) delivered = true
      if (inApp.skipped) errors.push(`In-app: ${inApp.reason}`)
    } catch (err) {
      result.channels.inApp = { error: err.message }
      errors.push(`In-app: ${err.message}`)
    }
  }

  if (channels.includes('email')) {
    try {
      const emails = [...new Set(recipients.map((r) => r.email).filter(Boolean))]
      if (!emails.length) throw new Error('No recipient email addresses')
      const delivery = await sendLoggedDirectEmail({
        eventKey: 'tat_reminder',
        source: 'tat',
        to: emails,
        subject: event.title,
        html: emailHtml(event),
        text: event.body,
        body: event.body,
        link: event.link,
        data: {
          tatEventId: event.id,
          module: event.module,
          sourceKey: event.sourceKey,
          sourceRecordId: event.sourceRecordId,
          dueAt: event.dueAt,
          severity: event.severity,
        },
      })
      if (!delivery.sent) throw new Error(delivery.error || 'Email send failed')
      result.channels.email = { sent: true, to: emails, logId: delivery.log?.id }
      delivered = true
    } catch (err) {
      result.channels.email = { sent: false, error: err.message }
      errors.push(`Email: ${err.message}`)
    }
  }

  if (delivered) {
    await event.update({
      status: 'sent',
      sentAt: event.sentAt || new Date(),
      lastError: null,
      delivery: { ...result, errors },
    })
    return { sent: true }
  }

  await event.update({
    status: 'failed',
    lastError: errors.join('; ') || 'No channel delivered the reminder',
    delivery: { ...result, errors },
  })
  return { failed: true }
}

async function dispatchPendingEvents(run) {
  const events = await TatReminderEvent.findAll({
    where: { status: { [Op.in]: ['pending', 'failed'] } },
    include: [{ association: 'rule', required: false, paranoid: false }],
    order: [['createdAt', 'ASC']],
    limit: 500,
  })
  let sent = 0
  let failed = 0
  for (const event of events) {
    try {
      const outcome = await dispatchEvent(event, event.rule)
      if (outcome.sent) sent += 1
      if (outcome.failed) failed += 1
    } catch (err) {
      failed += 1
      run.errors = [...(run.errors || []), `Delivery ${event.id}: ${err.message}`]
      await event.update({ status: 'failed', lastError: err.message }).catch(() => {})
    }
  }
  return { sent, failed }
}

async function acquireLock() {
  const connection = await sequelize.connectionManager.getConnection()
  try {
    const result = await connection.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_KEY])
    if (result.rows?.[0]?.locked) return { connection, acquired: true }
    sequelize.connectionManager.releaseConnection(connection)
    return { acquired: false }
  } catch (err) {
    sequelize.connectionManager.releaseConnection(connection)
    throw err
  }
}

async function releaseLock(connection) {
  if (!connection) return
  try {
    await connection.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY])
  } finally {
    sequelize.connectionManager.releaseConnection(connection)
  }
}

async function runTatEvaluation({ triggeredBy = 'scheduler', ruleId = null } = {}) {
  const features = config.features || {}
  if (features.adminTatAlerts === false && features.settingsTatReminders === false) {
    return { skipped: true, reason: 'TAT modules are disabled' }
  }
  const lock = await acquireLock()
  if (!lock.acquired) return { skipped: true, reason: 'another TAT run is in progress' }

  const startedAt = new Date()
  let run
  try {
    run = await TatReminderRun.create({ startedAt, status: 'running', triggeredBy, errors: [] })
    const where = { isActive: true }
    if (ruleId) where.id = ruleId
    const rules = await TatReminderRule.findAll({ where, order: [['module', 'ASC'], ['name', 'ASC']] })
    run.rulesEvaluated = rules.length
    for (const rule of rules) {
      try {
        const result = await evaluateRule(rule, run)
        run.recordsScanned += result.recordsScanned
        run.eventsCreated += result.eventsCreated
        run.eventsResolved += result.eventsResolved
        if (result.errors.length) run.errors = [...(run.errors || []), ...result.errors]
      } catch (err) {
        run.errors = [...(run.errors || []), `${rule.name}: ${err.message}`]
      }
      await run.save()
    }

    const delivery = await dispatchPendingEvents(run)
    run.eventsSent = delivery.sent
    run.eventsFailed = delivery.failed
    run.finishedAt = new Date()
    run.durationMs = run.finishedAt.getTime() - startedAt.getTime()
    run.status = (run.errors || []).length ? 'completed_with_errors' : 'completed'
    await run.save()
    return {
      id: run.id,
      status: run.status,
      rulesEvaluated: run.rulesEvaluated,
      recordsScanned: run.recordsScanned,
      eventsCreated: run.eventsCreated,
      eventsSent: run.eventsSent,
      eventsFailed: run.eventsFailed,
      eventsResolved: run.eventsResolved,
      durationMs: run.durationMs,
    }
  } catch (err) {
    if (run) {
      run.finishedAt = new Date()
      run.durationMs = run.finishedAt.getTime() - startedAt.getTime()
      run.status = 'failed'
      run.errors = [...(run.errors || []), err.message]
      await run.save().catch(() => {})
    }
    throw err
  } finally {
    await releaseLock(lock.connection)
  }
}

module.exports = { runTatEvaluation, evaluateRule, dispatchEvent, dispatchPendingEvents, computeDue, isClosed }
