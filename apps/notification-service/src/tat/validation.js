'use strict'

const { AppError } = require('@aerospace/shared-utils')
const { getSource } = require('./sources')
const { defaultRule } = require('./defaults')

const CHANNELS = new Set(['in_app', 'email'])
const TIMINGS = new Set(['before', 'on', 'after'])
const SEVERITIES = new Set(['info', 'warning', 'critical'])
const UNITS = new Set(['days', 'weeks', 'months'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function stringArray(value, field) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new AppError(400, `${field} must be an array`)
  return [...new Set(value.map((item) => String(item).trim()).filter(Boolean))]
}

function boolean(value, fallback) {
  if (value === undefined || value === null) return fallback
  return value === true || value === 'true'
}

function integer(value, field, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed)) throw new AppError(400, `${field} must be a whole number`)
  if (parsed < min || parsed > max) throw new AppError(400, `${field} must be between ${min} and ${max}`)
  return parsed
}

function normalizeSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) throw new AppError(400, 'At least one reminder step is required')
  if (steps.length > 20) throw new AppError(400, 'A maximum of 20 reminder steps is allowed')
  const keys = new Set()
  return steps.map((step, index) => {
    const key = String(step.key || '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_')
    if (!key) throw new AppError(400, `reminderSteps[${index}].key is required`)
    if (keys.has(key)) throw new AppError(400, `Duplicate reminder step key: ${key}`)
    keys.add(key)
    const timing = String(step.timing || 'before').toLowerCase()
    if (!TIMINGS.has(timing)) throw new AppError(400, `Invalid timing for reminder step ${key}`)
    const severity = String(step.severity || 'warning').toLowerCase()
    if (!SEVERITIES.has(severity)) throw new AppError(400, `Invalid severity for reminder step ${key}`)
    return {
      key,
      label: String(step.label || key).slice(0, 120),
      timing,
      days: integer(step.days, `reminderSteps[${index}].days`, 0, 0, 3650),
      severity,
    }
  })
}

function normalizeRecipients(recipients = {}) {
  if (typeof recipients !== 'object' || Array.isArray(recipients)) {
    throw new AppError(400, 'recipients must be an object')
  }
  const roles = stringArray(recipients.roles, 'recipients.roles')
  const users = stringArray(recipients.users, 'recipients.users')
  const invalidUsers = users.filter((id) => !UUID.test(id))
  if (invalidUsers.length) throw new AppError(400, `Invalid recipient user ids: ${invalidUsers.join(', ')}`)
  return {
    roles,
    users,
    includeAssignee: boolean(recipients.includeAssignee, false),
  }
}

function normalizeChannels(channels) {
  const values = stringArray(channels, 'channels')
  if (values.length === 0) return ['in_app']
  const invalid = values.filter((channel) => !CHANNELS.has(channel))
  if (invalid.length) throw new AppError(400, `Unsupported channels: ${invalid.join(', ')}`)
  return values
}

function mergePayload(payload, base) {
  return { ...base, ...payload }
}

function validateRule(payload, { partial = false, existing = null } = {}) {
  if (!payload || typeof payload !== 'object') throw new AppError(400, 'Rule payload is required')

  let source = null
  const sourceKey = payload.sourceKey || existing?.sourceKey
  if (sourceKey) {
    source = getSource(sourceKey)
    if (!source) throw new AppError(400, `Unknown TAT source: ${sourceKey}`)
  } else if (!partial) {
    throw new AppError(400, 'sourceKey is required')
  }

  const base = existing ? existing.get({ plain: true }) : source ? defaultRule(source) : {}
  const merged = mergePayload(payload, base)

  if (!source) throw new AppError(400, 'A valid sourceKey is required')
  if (existing && payload.sourceKey && payload.sourceKey !== existing.sourceKey) {
    throw new AppError(400, 'sourceKey cannot be changed after a rule is created')
  }

  const name = String(merged.name || '').trim()
  if (!name) throw new AppError(400, 'name is required')
  if (name.length > 200) throw new AppError(400, 'name must be 200 characters or fewer')

  const dueField = merged.dueField ? String(merged.dueField) : null
  const startField = merged.startField ? String(merged.startField) : null
  if (dueField && !source.dueFields.some((field) => field.column === dueField)) {
    throw new AppError(400, `Invalid dueField for ${source.label}`)
  }
  if (startField && !source.startFields.some((field) => field.column === startField)) {
    throw new AppError(400, `Invalid startField for ${source.label}`)
  }

  const durationValue = merged.durationValue === null || merged.durationValue === undefined || merged.durationValue === ''
    ? null
    : integer(merged.durationValue, 'durationValue', null, -3650, 3650)
  const durationUnit = merged.durationUnit ? String(merged.durationUnit).toLowerCase() : null
  if (durationUnit && !UNITS.has(durationUnit)) throw new AppError(400, 'durationUnit must be days, weeks, or months')
  if (!dueField && durationValue === null) throw new AppError(400, 'Set a due date field or a TAT duration')
  if (durationValue !== null && !startField) throw new AppError(400, 'startField is required when a duration is used')

  const openStatuses = stringArray(merged.openStatuses, 'openStatuses')
  const closedStatuses = stringArray(merged.closedStatuses, 'closedStatuses')
  if (openStatuses.length && closedStatuses.length) {
    const overlap = openStatuses.filter((status) => closedStatuses.includes(status))
    if (overlap.length) throw new AppError(400, `Statuses cannot be both open and closed: ${overlap.join(', ')}`)
  }
  if (source.statusColumn && openStatuses.length === 0 && closedStatuses.length === 0) {
    throw new AppError(400, `Set at least one open or closed status for ${source.label}`)
  }

  const channels = normalizeChannels(merged.channels)
  const recipients = normalizeRecipients(merged.recipients)
  const reminderSteps = normalizeSteps(merged.reminderSteps)
  const subjectTemplate = merged.subjectTemplate ? String(merged.subjectTemplate).slice(0, 500) : null
  const bodyTemplate = merged.bodyTemplate ? String(merged.bodyTemplate).slice(0, 1000) : null
  const lookaheadDays = integer(merged.lookaheadDays, 'lookaheadDays', 30, 1, 365)
  const lookbackDays = integer(merged.lookbackDays, 'lookbackDays', 90, 0, 730)
  if (dueField) {
    const requiredLookahead = reminderSteps
      .filter((step) => step.timing === 'before')
      .reduce((max, step) => Math.max(max, step.days), 0)
    if (requiredLookahead > lookaheadDays) {
      throw new AppError(400, `lookaheadDays must be at least ${requiredLookahead} to cover the earliest reminder step`)
    }
  }
  const plantId = merged.plantId ? String(merged.plantId) : null
  if (plantId && !UUID.test(plantId)) throw new AppError(400, 'Invalid plantId')

  return {
    name,
    module: source.module,
    sourceKey: source.key,
    description: merged.description ? String(merged.description).slice(0, 2000) : null,
    plantId,
    startField,
    dueField,
    durationValue,
    durationUnit,
    openStatuses,
    closedStatuses,
    reminderSteps,
    recipients,
    channels,
    subjectTemplate,
    bodyTemplate,
    lookaheadDays,
    lookbackDays,
    isActive: boolean(merged.isActive, true),
  }
}

module.exports = { validateRule, UUID }
