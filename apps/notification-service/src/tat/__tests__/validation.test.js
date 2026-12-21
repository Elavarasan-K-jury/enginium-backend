'use strict'

const { validateRule } = require('../validation')

function message(fn) {
  try {
    fn()
  } catch (err) {
    return err.message
  }
  return ''
}

test('default rule payload validates', () => {
  const rule = validateRule({ name: 'Purchase Order TAT', sourceKey: 'material.purchase_order' })
  expect(rule.module).toBe('Material')
  expect(rule.openStatuses).toEqual(expect.arrayContaining(['draft', 'approved']))
})

test('status-bearing sources require at least one open or closed status', () => {
  const error = message(() => validateRule({
    name: 'Purchase Order TAT',
    sourceKey: 'material.purchase_order',
    openStatuses: [],
    closedStatuses: [],
  }))
  expect(error).toContain('Set at least one open or closed status')
})

test('sources without a status column allow blank statuses', () => {
  const rule = validateRule({
    name: 'Calibration TAT',
    sourceKey: 'quality.calibration_plan',
    openStatuses: [],
    closedStatuses: [],
  })
  expect(rule.sourceKey).toBe('quality.calibration_plan')
})

test('lookahead must cover the earliest before-due reminder step', () => {
  const error = message(() => validateRule({
    name: 'Purchase Order TAT',
    sourceKey: 'material.purchase_order',
    lookaheadDays: 3,
  }))
  expect(error).toContain('lookaheadDays must be at least 7')
})

test('overlapping open and closed statuses are rejected', () => {
  const error = message(() => validateRule({
    name: 'Purchase Order TAT',
    sourceKey: 'material.purchase_order',
    openStatuses: ['draft'],
    closedStatuses: ['draft'],
  }))
  expect(error).toContain('cannot be both open and closed')
})
