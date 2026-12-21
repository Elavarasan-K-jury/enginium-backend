'use strict'

const DAY_MS = 24 * 60 * 60 * 1000

function startOfDay(value) {
  const date = value instanceof Date ? new Date(value) : parseLocalDate(value)
  if (!date || Number.isNaN(date.getTime())) return null
  date.setHours(0, 0, 0, 0)
  return date
}

function parseLocalDate(value) {
  if (!value) return null
  if (value instanceof Date) return new Date(value)
  const text = String(value)
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return new Date(text)
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

function toDateKey(value) {
  const date = startOfDay(value)
  if (!date) return null
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function addDays(value, days) {
  const date = startOfDay(value)
  if (!date) return null
  date.setDate(date.getDate() + Number(days || 0))
  return date
}

function addMonths(value, months) {
  const date = startOfDay(value)
  if (!date) return null
  const day = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + Number(months || 0))
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  date.setDate(Math.min(day, last))
  return date
}

function addDuration(value, amount, unit) {
  if (amount === null || amount === undefined) return null
  if (unit === 'months') return addMonths(value, amount)
  if (unit === 'weeks') return addDays(value, Number(amount) * 7)
  return addDays(value, amount)
}

function diffDays(later, earlier) {
  const a = startOfDay(later)
  const b = startOfDay(earlier)
  if (!a || !b) return null
  return Math.round((a.getTime() - b.getTime()) / DAY_MS)
}

function reminderDate(due, step) {
  const anchor = startOfDay(due)
  if (!anchor) return null
  if (step.timing === 'before') return addDays(anchor, -Math.abs(Number(step.days) || 0))
  if (step.timing === 'after') return addDays(anchor, Math.abs(Number(step.days) || 0))
  return anchor
}

function formatDate(value) {
  const date = startOfDay(value)
  if (!date) return ''
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function renderTemplate(template, context) {
  if (!template) return ''
  return String(template).replace(/\{\{(\w+)\}\}/g, (_match, key) => {
    const value = context[key]
    return value === undefined || value === null ? '' : String(value)
  })
}

function pluralizeStep(step) {
  if (!step) return 'due'
  if (step.timing === 'before') return `${step.days} day${step.days === 1 ? '' : 's'} before due`
  if (step.timing === 'after') return `${step.days} day${step.days === 1 ? '' : 's'} overdue`
  return 'due today'
}

module.exports = {
  DAY_MS,
  startOfDay,
  parseLocalDate,
  toDateKey,
  addDays,
  addMonths,
  addDuration,
  diffDays,
  reminderDate,
  formatDate,
  renderTemplate,
  pluralizeStep,
}
