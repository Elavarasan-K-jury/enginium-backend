'use strict'

const { sources } = require('./sources')

const BASE_STEPS = [
  { key: 'before_7d', label: '7 days before due', timing: 'before', days: 7, severity: 'warning' },
  { key: 'due_today', label: 'Due today', timing: 'on', days: 0, severity: 'warning' },
  { key: 'overdue_1d', label: '1 day overdue', timing: 'after', days: 1, severity: 'critical' },
  { key: 'overdue_7d', label: '7 days overdue', timing: 'after', days: 7, severity: 'critical' },
]

const QUALITY_STEPS = [
  { key: 'before_30d', label: '30 days before due', timing: 'before', days: 30, severity: 'info' },
  { key: 'before_7d', label: '7 days before due', timing: 'before', days: 7, severity: 'warning' },
  { key: 'due_today', label: 'Due today', timing: 'on', days: 0, severity: 'warning' },
  { key: 'overdue_7d', label: '7 days overdue', timing: 'after', days: 7, severity: 'critical' },
]

const TRAINING_STEPS = [
  { key: 'before_7d', label: '7 days before due', timing: 'before', days: 7, severity: 'info' },
  { key: 'due_today', label: 'Due today', timing: 'on', days: 0, severity: 'warning' },
  { key: 'overdue_1d', label: '1 day overdue', timing: 'after', days: 1, severity: 'critical' },
]

function stepsFor(sourceKey) {
  if (sourceKey.startsWith('quality.')) return QUALITY_STEPS
  if (sourceKey.startsWith('training.')) return TRAINING_STEPS
  return BASE_STEPS
}

function defaultRecipients(source) {
  return {
    roles: [...new Set([source.roleHint, 'system-admin'].filter(Boolean))],
    users: [],
    includeAssignee: Boolean(source.assigneeColumn),
  }
}

function defaultRule(source) {
  return {
    plantId: null,
    name: `${source.label} TAT`,
    module: source.module,
    sourceKey: source.key,
    description: `Automatic reminders for ${source.label.toLowerCase()} records approaching or past their due date.`,
    startField: source.defaultStartField,
    dueField: source.defaultDueField,
    durationValue: null,
    durationUnit: null,
    openStatuses: [...source.openStatuses],
    closedStatuses: [...source.closedStatuses],
    reminderSteps: stepsFor(source.key).map((step) => ({ ...step })),
    recipients: defaultRecipients(source),
    channels: ['in_app', 'email'],
    subjectTemplate: '{{stepLabel}}: {{recordLabel}}',
    bodyTemplate: '{{recordLabel}} is {{stepLabelLower}} (due {{dueDate}}). Please take action.',
    lookaheadDays: 30,
    lookbackDays: 90,
    isActive: true,
    seedKey: `default:${source.key}`,
  }
}

function defaultRules() {
  return sources.map(defaultRule)
}

module.exports = { BASE_STEPS, QUALITY_STEPS, TRAINING_STEPS, defaultRules, defaultRule, stepsFor }
