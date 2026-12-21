'use strict'

const { Op, QueryTypes } = require('sequelize')
const { AppError, NotFoundError } = require('@aerospace/shared-utils')
const { sequelize, TatReminderRule, TatReminderEvent, TatReminderRun } = require('../models')
const { sources, sourceOptions, getSource } = require('../tat/sources')
const { validateRule } = require('../tat/validation')
const { resolveRecipients, recipientOptions } = require('../tat/recipients')
const { runTatEvaluation } = require('../tat/evaluator')
const { startOfDay, addDays, toDateKey } = require('../tat/utils')

const OPEN_STATUSES = ['pending', 'sent', 'acknowledged', 'failed']
const ADMIN_PERMISSIONS = new Set(['SYSTEM_ADMIN', 'ALL_ACCESS'])

function formatLocalDateTime(value) {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function csvCell(value) {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function hasPermission(user, slug) {
  const permissions = user?.permissions || []
  return permissions.includes(slug) || permissions.some((permission) => ADMIN_PERMISSIONS.has(permission))
}

function canViewAll(user) {
  return hasPermission(user, 'TAT_REMINDER_VIEW_ALL')
}

function parseStatuses(value) {
  if (!value || value === 'open' || value === 'active') return OPEN_STATUSES
  if (value === 'all') return null
  return String(value).split(',').map((status) => status.trim()).filter(Boolean)
}

function rulePayload(rule) {
  if (!rule) return null
  const value = rule.get ? rule.get({ plain: true }) : rule
  return value
}

async function getPlantIds(userId) {
  const rows = await sequelize.query(
    `SELECT plant_id AS "plantId"
     FROM user_plant_assignments
     WHERE user_id = :userId
       AND status = 'active'
       AND valid_from <= NOW()
       AND (valid_to IS NULL OR valid_to >= NOW())`,
    { replacements: { userId }, type: QueryTypes.SELECT }
  )
  return new Set(rows.map((row) => row.plantId))
}

function sqlArray(values, cast) {
  if (!values.length) return null
  const list = values.map((value) => sequelize.escape(String(value))).join(', ')
  return `ARRAY[${list}]::${cast}[]`
}

async function visibilityContext(req) {
  const user = req.user
  const viewAll = canViewAll(user)
  const allowedSourceKeys = viewAll
    ? []
    : sources.filter((source) => hasPermission(user, source.permissionSlug)).map((source) => source.key)
  return {
    user,
    viewAll,
    allowedSourceKeys,
    plantIds: await getPlantIds(user.id),
  }
}

function recipientConfig(event) {
  const ruleRecipients = event.rule?.recipients || {}
  const metadata = event.metadata || {}
  return {
    roles: Array.isArray(ruleRecipients.roles) ? ruleRecipients.roles : (Array.isArray(metadata.recipientRoles) ? metadata.recipientRoles : []),
    users: Array.isArray(ruleRecipients.users) ? ruleRecipients.users : (Array.isArray(metadata.recipientUserIds) ? metadata.recipientUserIds : []),
    includeAssignee: ruleRecipients.includeAssignee !== undefined
      ? ruleRecipients.includeAssignee !== false
      : metadata.includeAssignee !== false,
  }
}

function isVisibleToUser(context, event) {
  if (context.viewAll) return true
  const source = getSource(event.sourceKey)
  if (!source) return false
  if (!hasPermission(context.user, source.permissionSlug)) return false

  const recipients = recipientConfig(event)
  const configured =
    recipients.roles.includes(context.user.roleSlug) ||
    recipients.users.includes(context.user.id) ||
    (recipients.includeAssignee && String(event.metadata?.assigneeId || '') === String(context.user.id))
  if (!configured) return false

  if (event.plantId && !context.plantIds.has(event.plantId)) return false
  return true
}

function visibilityPredicate(context) {
  if (context.viewAll) return 'TRUE'
  const sourceKeys = sqlArray(context.allowedSourceKeys, 'text')
  if (!sourceKeys) return 'FALSE'

  const branches = [`e.source_key = ANY(${sourceKeys})`]
  const roles = context.user?.roleSlug ? sqlArray([context.user.roleSlug], 'text') : null
  const users = context.user?.id ? sqlArray([context.user.id], 'text') : null
  if (roles) {
    branches.push(`jsonb_exists_any(COALESCE(r.recipients->'roles', e.metadata->'recipientRoles', '[]'::jsonb), ${roles})`)
  }
  if (users) {
    branches.push(`jsonb_exists_any(COALESCE(r.recipients->'users', e.metadata->'recipientUserIds', '[]'::jsonb), ${users})`)
    branches.push(`(COALESCE((r.recipients->>'includeAssignee')::boolean, (e.metadata->>'includeAssignee')::boolean, TRUE) = TRUE AND e.metadata->>'assigneeId' = ${sequelize.escape(String(context.user.id))})`)
  }

  const plantIds = sqlArray([...context.plantIds], 'uuid')
  const plantPredicate = plantIds
    ? `(e.plant_id IS NULL OR e.plant_id = ANY(${plantIds}))`
    : 'e.plant_id IS NULL'

  return `(${branches.join(' OR ')}) AND ${plantPredicate}`
}

function buildEventFilters(req, options = {}) {
  const statuses = Object.prototype.hasOwnProperty.call(options, 'statuses')
    ? options.statuses
    : parseStatuses(req.query.status)
  const clauses = ['e.deleted_at IS NULL']
  const replacements = {}
  if (statuses && statuses.length) clauses.push(`e.status = ANY(${sqlArray(statuses, 'text')})`)
  if (req.query.module) {
    clauses.push('e.module = :module')
    replacements.module = String(req.query.module)
  }
  if (req.query.severity) {
    clauses.push('e.severity = :severity')
    replacements.severity = String(req.query.severity)
  }
  if (req.query.sourceKey) {
    clauses.push('e.source_key = :sourceKey')
    replacements.sourceKey = String(req.query.sourceKey)
  }
  if (req.query.ruleId) {
    clauses.push('e.rule_id = :ruleId::uuid')
    replacements.ruleId = String(req.query.ruleId)
  }
  if (req.query.dueFrom) {
    clauses.push('e.due_at >= :dueFrom')
    replacements.dueFrom = startOfDay(req.query.dueFrom)
  }
  if (req.query.dueTo) {
    clauses.push('e.due_at <= :dueTo')
    replacements.dueTo = startOfDay(req.query.dueTo)
  }
  if (req.query.search) {
    const search = `%${String(req.query.search).trim()}%`
    clauses.push('(e.title ILIKE :search OR e.body ILIKE :search OR e.record_label ILIKE :search OR e.source_record_id ILIKE :search)')
    replacements.search = search
  }
  return { clauses: clauses.join(' AND '), replacements }
}

async function queryVisibleEvents(req, { limit = 5000, offset = 0, statuses, order = 'e.due_at ASC, e.created_at DESC', withCount = false } = {}) {
  const context = await visibilityContext(req)
  const filters = buildEventFilters(req, { statuses })
  const where = `${filters.clauses} AND ${visibilityPredicate(context)}`
  const from = 'FROM tat_reminder_events e LEFT JOIN tat_reminder_rules r ON r.id = e.rule_id'
  let total = 0
  if (withCount) {
    const countRows = await sequelize.query(
      `SELECT COUNT(*)::int AS count ${from} WHERE ${where}`,
      { replacements: filters.replacements, type: QueryTypes.SELECT }
    )
    total = Number(countRows[0]?.count) || 0
  }
  const limitClause = limit === null ? '' : 'LIMIT :limit OFFSET :offset'
  const replacements = { ...filters.replacements, limit, offset }
  const idRows = await sequelize.query(
    `SELECT e.id ${from} WHERE ${where} ORDER BY ${order} ${limitClause}`,
    { replacements, type: QueryTypes.SELECT }
  )
  const ids = idRows.map((row) => row.id)
  if (!ids.length) return { rows: [], total: withCount ? total : 0, context }
  const rows = await TatReminderEvent.findAll({
    where: { id: { [Op.in]: ids } },
    include: [{ association: 'rule', required: false, paranoid: false }],
  })
  const byId = new Map(rows.map((row) => [row.id, row]))
  return {
    rows: ids.map((id) => byId.get(id)).filter(Boolean),
    total: withCount ? total : ids.length,
    context,
  }
}

async function resolveRuleEvents(ruleId, reason) {
  await TatReminderEvent.update(
    { status: 'resolved', resolvedAt: new Date(), resolutionReason: reason },
    { where: { ruleId, status: { [Op.in]: OPEN_STATUSES } } }
  )
}

exports.sources = async (_req, res, next) => {
  try {
    res.json({ success: true, data: sourceOptions() })
  } catch (err) { next(err) }
}

exports.recipientOptions = async (_req, res, next) => {
  try {
    res.json({ success: true, data: await recipientOptions() })
  } catch (err) { next(err) }
}

exports.listRules = async (_req, res, next) => {
  try {
    const rules = await TatReminderRule.findAll({ order: [['module', 'ASC'], ['name', 'ASC']] })
    const counts = await TatReminderEvent.findAll({
      attributes: ['ruleId', 'status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      group: ['ruleId', 'status'],
      raw: true,
    })
    const countMap = new Map()
    for (const row of counts) {
      if (!countMap.has(row.ruleId)) countMap.set(row.ruleId, { open: 0, resolved: 0, total: 0 })
      const entry = countMap.get(row.ruleId)
      const count = Number(row.count)
      entry.total += count
      if (OPEN_STATUSES.includes(row.status)) entry.open += count
      else entry.resolved += count
    }
    res.json({
      success: true,
      data: rules.map((rule) => ({ ...rulePayload(rule), counts: countMap.get(rule.id) || { open: 0, resolved: 0, total: 0 } })),
    })
  } catch (err) { next(err) }
}

exports.getRule = async (req, res, next) => {
  try {
    const rule = await TatReminderRule.findByPk(req.params.id)
    if (!rule) throw new NotFoundError('TAT rule')
    res.json({ success: true, data: rule })
  } catch (err) { next(err) }
}

exports.createRule = async (req, res, next) => {
  try {
    const values = validateRule(req.body, { partial: false })
    const rule = await TatReminderRule.create({ ...values, createdBy: req.user.id, updatedBy: req.user.id })
    res.status(201).json({ success: true, data: rule })
  } catch (err) { next(err) }
}

exports.updateRule = async (req, res, next) => {
  try {
    const rule = await TatReminderRule.findByPk(req.params.id)
    if (!rule) throw new NotFoundError('TAT rule')
    const values = validateRule(req.body, { partial: true, existing: rule })
    const deactivating = rule.isActive === true && values.isActive === false
    await rule.update({ ...values, updatedBy: req.user.id })
    if (deactivating) await resolveRuleEvents(rule.id, 'rule_deactivated')
    res.json({ success: true, data: rule })
  } catch (err) { next(err) }
}

exports.deleteRule = async (req, res, next) => {
  try {
    const rule = await TatReminderRule.findByPk(req.params.id)
    if (!rule) throw new NotFoundError('TAT rule')
    await resolveRuleEvents(rule.id, 'rule_deleted')
    await rule.destroy()
    res.json({ success: true, message: 'TAT rule deleted' })
  } catch (err) { next(err) }
}

exports.listEvents = async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1)
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50))
    const offset = (page - 1) * limit
    const { rows, total } = await queryVisibleEvents(req, { limit, offset, withCount: true })
    res.json({
      success: true,
      data: rows,
      total,
      page,
      limit,
    })
  } catch (err) { next(err) }
}

exports.summary = async (req, res, next) => {
  try {
    const context = await visibilityContext(req)
    const filters = buildEventFilters(req, { statuses: OPEN_STATUSES })
    const where = `${filters.clauses} AND ${visibilityPredicate(context)}`
    const today = startOfDay(new Date())
    const soon = addDays(today, 7)
    const moduleRows = await sequelize.query(
      `SELECT e.module,
              COUNT(*)::int AS count,
              SUM(CASE WHEN e.due_at < :today THEN 1 ELSE 0 END)::int AS overdue,
              SUM(CASE WHEN e.due_at >= :today AND e.due_at <= :soon THEN 1 ELSE 0 END)::int AS due_soon,
              SUM(CASE WHEN e.severity = 'critical' THEN 1 ELSE 0 END)::int AS critical,
              SUM(CASE WHEN e.status = 'acknowledged' THEN 1 ELSE 0 END)::int AS acknowledged
       FROM tat_reminder_events e
       LEFT JOIN tat_reminder_rules r ON r.id = e.rule_id
       WHERE ${where}
       GROUP BY e.module
       ORDER BY count DESC`,
      {
        replacements: { ...filters.replacements, today, soon },
        type: QueryTypes.SELECT,
      }
    )
    const { total: resolvedTotal } = await queryVisibleEvents(req, {
      limit: 1,
      statuses: ['resolved', 'dismissed'],
      withCount: true,
    })
    const { rows: upcoming } = await queryVisibleEvents(req, {
      limit: 5,
      statuses: OPEN_STATUSES,
      order: 'e.due_at ASC, e.created_at DESC',
    })
    const byModule = moduleRows.map((row) => ({ module: row.module, count: Number(row.count) }))
    const totals = moduleRows.reduce((sum, row) => ({
      total: sum.total + Number(row.count),
      overdue: sum.overdue + Number(row.overdue),
      dueSoon: sum.dueSoon + Number(row.due_soon),
      critical: sum.critical + Number(row.critical),
      acknowledged: sum.acknowledged + Number(row.acknowledged),
    }), { total: 0, overdue: 0, dueSoon: 0, critical: 0, acknowledged: 0 })
    res.json({
      success: true,
      data: {
        ...totals,
        resolved: resolvedTotal,
        byModule,
        upcoming,
      },
    })
  } catch (err) { next(err) }
}

async function getVisibleEvent(req) {
  const event = await TatReminderEvent.findByPk(req.params.id, {
    include: [{ association: 'rule', required: false, paranoid: false }],
  })
  if (!event) throw new NotFoundError('TAT alert')
  const context = await visibilityContext(req)
  if (!isVisibleToUser(context, event)) throw new AppError(403, 'You do not have access to this TAT alert')
  return event
}

exports.acknowledge = async (req, res, next) => {
  try {
    const event = await getVisibleEvent(req)
    if (!OPEN_STATUSES.includes(event.status)) throw new AppError(409, 'Only open TAT alerts can be acknowledged')
    await event.update({ status: 'acknowledged', acknowledgedBy: req.user.id, acknowledgedAt: new Date() })
    res.json({ success: true, data: event })
  } catch (err) { next(err) }
}

exports.dismiss = async (req, res, next) => {
  try {
    const event = await getVisibleEvent(req)
    if (!OPEN_STATUSES.includes(event.status)) throw new AppError(409, 'Only open TAT alerts can be dismissed')
    await event.update({
      status: 'dismissed',
      dismissedBy: req.user.id,
      dismissedAt: new Date(),
      dismissReason: req.body?.reason ? String(req.body.reason).slice(0, 2000) : null,
    })
    res.json({ success: true, data: event })
  } catch (err) { next(err) }
}

exports.runNow = async (req, res, next) => {
  try {
    const ruleId = req.body?.ruleId || null
    if (ruleId) {
      const rule = await TatReminderRule.findByPk(ruleId)
      if (!rule) throw new NotFoundError('TAT rule')
      if (!rule.isActive) throw new AppError(409, 'TAT rule is inactive')
    }
    const result = await runTatEvaluation({ triggeredBy: 'manual', ruleId })
    if (result.skipped) throw new AppError(409, result.reason || 'TAT run is already in progress')
    res.json({ success: true, data: result })
  } catch (err) { next(err) }
}

exports.listRuns = async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20))
    const runs = await TatReminderRun.findAll({ order: [['startedAt', 'DESC']], limit })
    res.json({ success: true, data: runs })
  } catch (err) { next(err) }
}

exports.exportEvents = async (req, res, next) => {
  try {
    const { rows } = await queryVisibleEvents(req, {
      limit: null,
      order: 'e.due_at ASC, e.created_at DESC',
    })
    const headers = ['Title', 'Module', 'Source', 'Record', 'Step', 'Severity', 'Status', 'Due Date', 'Created At', 'Resolved At', 'Resolution']
    const lines = [headers.join(',')]
    for (const event of rows) {
      lines.push([
        event.title,
        event.module,
        event.sourceKey,
        event.recordLabel,
        event.stepLabel,
        event.severity,
        event.status,
        toDateKey(event.dueAt) || '',
        formatLocalDateTime(event.createdAt),
        formatLocalDateTime(event.resolvedAt),
        event.resolutionReason,
      ].map(csvCell).join(','))
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="tat-alerts-${toDateKey(new Date())}.csv"`)
    res.send(lines.join('\n'))
  } catch (err) { next(err) }
}

exports.preview = async (req, res, next) => {
  try {
    const rule = await TatReminderRule.findByPk(req.params.id)
    if (!rule) throw new NotFoundError('TAT rule')
    const source = getSource(rule.sourceKey)
    if (!source) throw new AppError(400, 'Unknown TAT source')
    const sample = await resolveRecipients(rule, source, { plantId: rule.plantId, assigneeId: null })
    res.json({
      success: true,
      data: {
        recipientCount: sample.length,
        recipients: sample.slice(0, 50),
        steps: rule.reminderSteps,
        channels: rule.channels,
      },
    })
  } catch (err) { next(err) }
}
