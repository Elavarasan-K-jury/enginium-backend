const { manpowerEfficiencyService } = require('../manpowerEfficiency.service')
const { productionService } = require('../production.service')

const cards = [{ id: 'card1', routeCardNo: 'RC-1', workOrderId: 'wo1', batchId: 'batch1', workOrderBatchNumber: 'B-1', partNumberName: 'PN-1 - Part', productId: 'p1' }]
const lines = [
  { id: 'l1', routeCardId: 'card1', sequenceNo: 1, operationDetail: 'Op10', standardSetupMinutes: 30, standardCycleMinutes: 2 },
  { id: 'l2', routeCardId: 'card1', sequenceNo: 2, operationDetail: 'Op20', standardSetupMinutes: 20, standardCycleMinutes: 1.5 },
  { id: 'l3', routeCardId: 'card1', sequenceNo: 3, operationDetail: 'Op30', standardSetupMinutes: null, standardCycleMinutes: null },
]
const logs = [
  { id: 'g1', date: '2026-12-01', routeCardNo: 'RC-1', routeCardLineId: 'l1', operationDetail: 'Op10', operatorUserId: 'u1', operatorName: 'Asha', startTime: '09:00', endTime: '10:00', durationMinutes: 60, quantityProduced: 20, acceptedQty: 18, qaBy: 'QA' },
  { id: 'g2', date: '2026-12-01', routeCardNo: 'RC-1', routeCardLineId: 'l1', operationDetail: 'Op10', operatorUserId: 'u2', operatorName: 'Ravi', startTime: '10:00', endTime: '10:30', durationMinutes: 30, quantityProduced: 10, qaBy: null },
  { id: 'g3', date: '2026-12-01', routeCardNo: 'RC-1', routeCardLineId: 'l2', operationDetail: 'Op20', operatorUserId: 'u1', operatorName: 'Asha', startTime: '11:00', endTime: '11:45', durationMinutes: 45, quantityProduced: 30, acceptedQty: 29, qaBy: 'QA' },
  { id: 'g4', date: '2026-12-01', routeCardNo: 'RC-1', routeCardLineId: 'l2', operationDetail: 'Op20', operatorUserId: 'u2', operatorName: 'Ravi', startTime: '11:45', endTime: '12:00', durationMinutes: 15, quantityProduced: 5, acceptedQty: 5, qaBy: 'QA' },
  { id: 'g5', date: '2026-12-01', routeCardNo: 'RC-1', routeCardLineId: 'l3', operationDetail: 'Op30', operatorUserId: 'u2', operatorName: 'Ravi', startTime: '12:00', endTime: '12:30', durationMinutes: 30, quantityProduced: 4, qaBy: null },
  { id: 'g6', date: '2026-12-01', routeCardNo: 'RC-UNKNOWN', operationDetail: 'Legacy Op', operatorUserId: null, operatorName: 'Legacy Worker', startTime: '13:00', endTime: '13:20', quantityProduced: 2, qaBy: null },
]

function build(overrides = {}) {
  return manpowerEfficiencyService._buildTree({
    logs: overrides.logs || logs,
    routeCards: overrides.routeCards || cards,
    routeCardLines: overrides.routeCardLines || lines,
    batches: overrides.batches || [{ id: 'batch1', batchNumber: 'B-1' }],
    workOrders: overrides.workOrders || [{ id: 'wo1', workOrderBatchNumber: 'WO-1', customerOrderNo: 'CO-1', partNumberName: 'PN-1 - Part', quantity: 50 }],
  })
}

describe('manpower efficiency report', () => {
  test('rolls standard time up by operation, route card, batch and work order', () => {
    const tree = build()
    const wo = tree.find((row) => row.id === 'wo1')
    expect(wo.actualMinutes).toBe(180)
    expect(wo.coveredActualMinutes).toBe(150)
    expect(wo.standardMinutes).toBe(157)
    expect(wo.efficiencyPercent).toBe(104.67)
    expect(wo.coverage).toBe('partial')
    expect(wo.provisional).toBe(true)
    expect(wo.batchCount).toBe(1)
    expect(wo.batches[0].batchNumber).toBe('B-1')
    expect(wo.batches[0].cards[0].routeCardNo).toBe('RC-1')

    const op10 = wo.batches[0].cards[0].operations.find((op) => op.operationDetail === 'Op10')
    expect(op10.standardAvailable).toBe(true)
    expect(op10.goodQty).toBe(28)
    expect(op10.earnedStandardMinutes).toBe(86)
    expect(op10.provisional).toBe(true)
    expect(op10.operators.find((op) => op.operatorName === 'Asha').allocatedStandardMinutes).toBeCloseTo(57.3333, 3)
    expect(op10.operators.find((op) => op.operatorName === 'Ravi').allocatedStandardMinutes).toBeCloseTo(28.6667, 3)

    const op30 = wo.batches[0].cards[0].operations.find((op) => op.operationDetail === 'Op30')
    expect(op30.standardAvailable).toBe(false)
    expect(op30.efficiencyPercent).toBeNull()
    expect(op30.coverageLabel).toBe('Missing standard')
  })

  test('calculates per-person efficiency from allocated standard and covered actual only', () => {
    const people = manpowerEfficiencyService._collectPeople(build())
    const asha = people.find((row) => row.operatorName === 'Asha')
    const ravi = people.find((row) => row.operatorName === 'Ravi')
    const legacy = people.find((row) => row.operatorName === 'Legacy Worker')

    expect(asha.actualMinutes).toBe(105)
    expect(asha.coveredActualMinutes).toBe(105)
    expect(asha.standardMinutes).toBeCloseTo(110.5833, 3)
    expect(asha.efficiencyPercent).toBe(105.32)
    expect(asha.provisional).toBe(false)

    expect(ravi.actualMinutes).toBe(75)
    expect(ravi.coveredActualMinutes).toBe(45)
    expect(ravi.standardMinutes).toBeCloseTo(46.4167, 3)
    expect(ravi.efficiencyPercent).toBe(103.15)
    expect(ravi.coverage).toBe('partial')
    expect(ravi.provisional).toBe(true)

    expect(legacy.unlinked).toBe(true)
    expect(legacy.actualMinutes).toBe(20)
    expect(legacy.coveredActualMinutes).toBe(0)
    expect(legacy.efficiencyPercent).toBeNull()
  })

  test('summary sums jobs and never averages percentages', () => {
    const tree = build()
    const summary = manpowerEfficiencyService._summarize(tree)
    expect(summary.workOrderCount).toBe(2)
    expect(summary.actualMinutes).toBe(200)
    expect(summary.coveredActualMinutes).toBe(150)
    expect(summary.standardMinutes).toBe(157)
    expect(summary.efficiencyPercent).toBe(104.67)
    expect(summary.provisional).toBe(true)
    expect(summary.coverage).toBe('partial')
    expect(summary.operatorCount).toBe(3)
  })

  test('resolves legacy logs only when a route card operation is unique', () => {
    const legacyLog = { id: 'legacy', date: '2026-12-01', routeCardNo: 'RC-1', operationDetail: 'Op10', operatorName: 'Old Timer', startTime: '09:00', endTime: '09:40', quantityProduced: 6, qaBy: 'QA', acceptedQty: 6 }
    const unique = build({ logs: [legacyLog] })[0].batches[0].cards[0]
    expect(unique.operations).toHaveLength(1)
    expect(unique.operations[0].operationDetail).toBe('Op10')
    expect(unique.unlinkedActualMinutes).toBe(0)

    const ambiguousLines = [
      { ...lines[0] },
      { ...lines[0], id: 'l1b', sequenceNo: 2 },
    ]
    const ambiguous = build({ logs: [legacyLog], routeCardLines: ambiguousLines })[0].batches[0].cards[0]
    expect(ambiguous.operations).toHaveLength(0)
    expect(ambiguous.unlinkedActualMinutes).toBe(40)
    expect(ambiguous.coveredActualMinutes).toBe(0)
  })
})

describe('log capture duration validation', () => {
  test('accepts same-day and overnight durations', () => {
    expect(productionService._strictDurationMinutes({ date: '2026-12-16', startTime: '09:00', endTime: '10:15' })).toBe(75)
    expect(productionService._strictDurationMinutes({ date: '2026-12-16', endDate: '2026-12-17', startTime: '22:30', endTime: '01:15' })).toBe(165)
    expect(productionService._strictDurationMinutes({ date: '2026-12-16', endDate: '2026-12-17', startTime: '09:00', endTime: '09:00' })).toBe(1440)
  })

  test('rejects missing, reversed, zero and over-24-hour durations', () => {
    expect(() => productionService._strictDurationMinutes({ date: '2026-12-16', startTime: '09:00' })).toThrow('Date, start time and end time are required')
    expect(() => productionService._strictDurationMinutes({ date: '2026-12-16', startTime: '10:00', endTime: '09:00' })).toThrow('End time must be after start time')
    expect(() => productionService._strictDurationMinutes({ date: '2026-12-16', startTime: '09:00', endTime: '09:00' })).toThrow('End time must be after start time')
    expect(() => productionService._strictDurationMinutes({ date: '2026-12-16', endDate: '2026-12-18', startTime: '09:00', endTime: '09:01' })).toThrow('cannot exceed 24 hours')
  })
})
