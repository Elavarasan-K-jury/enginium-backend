'use strict'

const ACTIVE_STATUSES = new Set(['pending', 'sent', 'acknowledged', 'failed'])

function baseDedupeKey(ruleId, sourceKey, recordId, stepKey, dueKey) {
  return [ruleId, sourceKey, recordId, stepKey, dueKey].join(':')
}

function eventBaseKey(event) {
  const stored = event?.metadata?.baseDedupeKey
  if (stored) return String(stored)
  return String(event?.dedupeKey || '').replace(/:g\d+$/, '')
}

function selectDedupeKey(base, events) {
  const relevant = events.filter((event) => eventBaseKey(event) === base)
  if (!relevant.length) return base
  if (relevant.some((event) => ACTIVE_STATUSES.has(event.status))) return null
  if (relevant.some((event) => event.status === 'dismissed')) return null
  return `${base}:g${relevant.length + 1}`
}

module.exports = { ACTIVE_STATUSES, baseDedupeKey, eventBaseKey, selectDedupeKey }
