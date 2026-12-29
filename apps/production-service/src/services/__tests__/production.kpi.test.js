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

  test('aggregates machine productivity with normalized names, stored durations and unassigned logs', () => {
    const result = productionService._summarizeProductionLogs([
      { date: '2026-12-26', machine: ' VMC-01 ', startTime: '09:00', endTime: '11:00', durationMinutes: 60, quantityProduced: 15, acceptedQty: 13, quantityRejected: 2 },
      { date: '2026-12-26', machine: 'vmc-01', startTime: '11:30', endTime: '12:20', durationMinutes: 50, quantityProduced: 25, acceptedQty: 25, quantityRejected: 0 },
      { date: '2026-12-26', machine: 'VMC-01', startTime: '09:00', endTime: '09:40', durationMinutes: 40, quantityProduced: 10, acceptedQty: 10, quantityRejected: 0 },
      { date: '2026-12-26', machine: 'LATHE-02', startTime: '10:00', endTime: '11:00', durationMinutes: 60, quantityProduced: 12, acceptedQty: 10, quantityRejected: 2 },
      { date: '2026-12-26', machine: '', startTime: '12:00', endTime: '12:30', durationMinutes: 30, quantityProduced: 5, acceptedQty: 5, quantityRejected: 0 },
      { date: '2026-12-26', machine: 'Unassigned', startTime: '13:00', endTime: '13:20', durationMinutes: 20, quantityProduced: 0, acceptedQty: 0, quantityRejected: 0 },
    ])

    expect(result.productionCount).toEqual({
      produced: 67,
      accepted: 63,
      rejected: 4,
      byMonth: [{ month: '2026-12', quantity: 67 }],
    })
    expect(result.machineHours).toEqual({
      totalHours: 4.33,
      assignedHours: 3.5,
      unassignedHours: 0.83,
      machineCount: 2,
      byMachine: [
        { machine: 'VMC-01', hours: 2.5 },
        { machine: 'LATHE-02', hours: 1 },
      ],
    })
    expect(result.machineProductivity).toMatchObject({
      activeMachineCount: 2,
      averageHoursPerMachine: 1.75,
      averageProductionPerMachine: 31,
      productionPerHour: 15.46,
      assignedHours: 3.5,
      assignedProduced: 62,
      unassignedHours: 0.83,
      unassignedLogCount: 2,
      unassignedProduced: 5,
    })
    expect(result.machineProductivity.byMachine).toEqual([
      {
        machine: 'VMC-01',
        logCount: 3,
        hours: 2.5,
        produced: 50,
        accepted: 48,
        rejected: 2,
        unitsPerHour: 20,
        acceptedPerHour: 19.2,
        hoursSharePercent: 71.43,
      },
      {
        machine: 'LATHE-02',
        logCount: 1,
        hours: 1,
        produced: 12,
        accepted: 10,
        rejected: 2,
        unitsPerHour: 12,
        acceptedPerHour: 10,
        hoursSharePercent: 28.57,
      },
    ])
  })

  test('falls back to log times when stored duration is missing and handles overnight logs', () => {
    const result = productionService._summarizeProductionLogs([
      { date: '2026-12-26', endDate: '2026-12-27', machine: 'M-1', startTime: '22:00', endTime: '01:00', durationMinutes: 0, quantityProduced: 6, acceptedQty: 6, quantityRejected: 0 },
    ])

    expect(result.machineHours.totalHours).toBe(3)
    expect(result.machineProductivity.byMachine[0]).toMatchObject({ machine: 'M-1', hours: 3, unitsPerHour: 2, acceptedPerHour: 2 })
  })

  test('guards zero-hour averages and keeps production for machines without logged time', () => {
    const result = productionService._summarizeProductionLogs([
      { date: '2026-12-26', machine: 'VMC-01', startTime: '', endTime: '', quantityProduced: 10, acceptedQty: 9, quantityRejected: 1 },
    ])

    expect(result.machineHours).toEqual({ totalHours: 0, assignedHours: 0, unassignedHours: 0, machineCount: 0, byMachine: [] })
    expect(result.machineProductivity).toMatchObject({
      activeMachineCount: 0,
      averageHoursPerMachine: 0,
      averageProductionPerMachine: 0,
      productionPerHour: null,
      unassignedHours: 0,
      unassignedLogCount: 0,
      unassignedProduced: 0,
    })
    expect(result.machineProductivity.byMachine[0]).toMatchObject({
      machine: 'VMC-01',
      logCount: 1,
      hours: 0,
      produced: 10,
      unitsPerHour: null,
      acceptedPerHour: null,
      hoursSharePercent: 0,
    })
  })

  test('returns zeroed machine KPIs with no production logs', () => {
    const result = productionService._summarizeProductionLogs([])

    expect(result.machineHours).toEqual({ totalHours: 0, assignedHours: 0, unassignedHours: 0, machineCount: 0, byMachine: [] })
    expect(result.machineProductivity).toEqual({
      activeMachineCount: 0,
      averageHoursPerMachine: 0,
      averageProductionPerMachine: 0,
      productionPerHour: null,
      assignedHours: 0,
      unassignedProduced: 0,
      assignedProduced: 0,
      unassignedHours: 0,
      unassignedLogCount: 0,
      byMachine: [],
    })
    expect(result.productionCount).toEqual({ produced: 0, accepted: 0, rejected: 0, byMonth: [] })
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
