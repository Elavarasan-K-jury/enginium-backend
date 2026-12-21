const { productionService } = require('../production.service')

const localDate = (offsetDays) => {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

describe('production KPI helpers', () => {
  test('calculates same-day and overnight logged hours', () => {
    expect(productionService._durationHours('2026-12-16', '2026-12-16', '09:00', '10:15')).toBe(1.25)
    expect(productionService._durationHours('2026-12-16', '2026-12-17', '22:30', '01:15')).toBe(2.75)
    expect(productionService._durationHours('2026-12-16', null, '22:30', '01:15')).toBe(2.75)
    expect(productionService._durationHours('2026-12-16', '2026-12-16', null, '10:15')).toBe(0)
  })

  test('counts delayed cards and operations from the latest schedule date', () => {
    const result = productionService._summarizeJobDelays({
      cards: [{ id: 'card-1', routeCardNo: 'RC-1', workOrderBatchNumber: 'B-1' }],
      batchById: new Map(),
      lines: [
        { routeCardId: 'card-1', operationDetail: 'Milling' },
        { routeCardId: 'card-1', operationDetail: 'Turning' },
      ],
      schedules: [
        { workOrderBatchNumber: 'B-1', operationDetail: 'Milling', scheduledDate: localDate(-5), status: 'Scheduled' },
        { workOrderBatchNumber: 'B-1', operationDetail: 'Turning', scheduledDate: localDate(2), status: 'Scheduled' },
      ],
    })

    expect(result.delayedCards).toBe(1)
    expect(result.delayedOperations).toBe(1)
    expect(result.items[0]).toMatchObject({ routeCardNo: 'RC-1', delayedOperations: 1, oldestScheduledDate: localDate(-5) })
  })

  test('does not delay a rescheduled operation whose latest date is in the future', () => {
    const result = productionService._summarizeJobDelays({
      cards: [{ id: 'card-1', routeCardNo: 'RC-1', workOrderBatchNumber: 'B-1' }],
      lines: [{ routeCardId: 'card-1', operationDetail: 'Milling' }],
      schedules: [
        { workOrderBatchNumber: 'B-1', operationDetail: 'Milling', scheduledDate: localDate(-5), status: 'Scheduled' },
        { workOrderBatchNumber: 'B-1', operationDetail: 'Milling', scheduledDate: localDate(2), status: 'Scheduled' },
      ],
    })

    expect(result.delayedCards).toBe(0)
    expect(result.delayedOperations).toBe(0)
  })

  test('honours the selected from date and ignores cancelled schedules', () => {
    const result = productionService._summarizeJobDelays({
      cards: [
        { id: 'card-1', routeCardNo: 'RC-1', workOrderBatchNumber: 'B-1' },
        { id: 'card-2', routeCardNo: 'RC-2', workOrderBatchNumber: 'B-2' },
      ],
      lines: [
        { routeCardId: 'card-1', operationDetail: 'Milling' },
        { routeCardId: 'card-2', operationDetail: 'Milling' },
      ],
      schedules: [
        { workOrderBatchNumber: 'B-1', operationDetail: 'Milling', scheduledDate: localDate(-10), status: 'Scheduled' },
        { workOrderBatchNumber: 'B-2', operationDetail: 'Milling', scheduledDate: localDate(-3), status: 'Cancelled' },
      ],
      from: localDate(-7),
    })

    expect(result.delayedCards).toBe(0)
    expect(result.delayedOperations).toBe(0)
  })
})
