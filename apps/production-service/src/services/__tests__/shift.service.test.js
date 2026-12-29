jest.mock('../../models', () => {
  const sequelize = {
    fn: jest.fn((...args) => args),
    col: jest.fn((...args) => args),
    where: jest.fn((...args) => args),
  }
  return {
    sequelize,
    Shift: {
      findOne: jest.fn(),
      create: jest.fn(),
      findByPk: jest.fn(),
      findAndCountAll: jest.fn(),
    },
  }
})

const { Op } = require('sequelize')
const { Shift } = require('../../models')
const {
  ShiftService,
  calculateShiftDuration,
  normalizeWeeklyOffDays,
  roundHours,
} = require('../shift.service')

const baseInput = {
  name: 'Shift A',
  description: 'Morning shift',
  startDate: '2026-12-26',
  startTime: '08:00',
  endDate: '2026-12-26',
  endTime: '16:30',
  weeklyOffDays: [6, 0],
}

function makeRow(overrides = {}) {
  const row = {
    id: 'shift-1',
    name: 'Shift A',
    description: 'Morning shift',
    startDate: '2026-12-26',
    startTime: '08:00',
    endDate: '2026-12-26',
    endTime: '16:30',
    totalWorkingMinutes: 510,
    weeklyOffDays: [0, 6],
    isActive: true,
    ...overrides,
  }
  row.update = jest.fn(async (patch) => {
    Object.assign(row, patch)
    return row
  })
  row.destroy = jest.fn(async () => undefined)
  row.toJSON = function toJSON() {
    const { update, destroy, toJSON, ...plain } = this
    return plain
  }
  return row
}

describe('shift duration and weekly off helpers', () => {
  test('calculates same-day duration in minutes', () => {
    expect(calculateShiftDuration(baseInput)).toBe(510)
    expect(roundHours(510)).toBe(8.5)
  })

  test('calculates overnight, month rollover and leap-day durations', () => {
    expect(calculateShiftDuration({
      startDate: '2026-12-26', startTime: '22:00', endDate: '2026-12-27', endTime: '06:00',
    })).toBe(480)
    expect(calculateShiftDuration({
      startDate: '2026-12-31', startTime: '23:00', endDate: '2027-01-01', endTime: '01:00',
    })).toBe(120)
    expect(calculateShiftDuration({
      startDate: '2028-02-28', startTime: '20:00', endDate: '2028-02-29', endTime: '20:00',
    })).toBe(1440)
  })

  test('accepts exactly 24 hours and rejects longer or non-positive windows', () => {
    expect(calculateShiftDuration({
      startDate: '2026-12-26', startTime: '08:00', endDate: '2026-12-27', endTime: '08:00',
    })).toBe(1440)
    expect(() => calculateShiftDuration({
      startDate: '2026-12-26', startTime: '08:00', endDate: '2026-12-27', endTime: '08:01',
    })).toThrow('cannot exceed 24 hours')
    expect(() => calculateShiftDuration({
      startDate: '2026-12-26', startTime: '08:00', endDate: '2026-12-26', endTime: '08:00',
    })).toThrow('must be after start')
    expect(() => calculateShiftDuration({
      startDate: '2026-12-27', startTime: '08:00', endDate: '2026-12-26', endTime: '16:00',
    })).toThrow('must be after start')
  })

  test('rejects invalid calendar dates and malformed dates or times', () => {
    expect(() => calculateShiftDuration({
      startDate: '2026-02-30', startTime: '08:00', endDate: '2026-03-01', endTime: '08:00',
    })).toThrow('Start date must be a valid date')
    expect(() => calculateShiftDuration({
      startDate: '2026-12-26', startTime: '24:00', endDate: '2026-12-27', endTime: '08:00',
    })).toThrow('Start time must be a valid time')
    expect(() => calculateShiftDuration({
      startDate: '2026-12-26', startTime: '08:00', endDate: '26-12-2026', endTime: '16:00',
    })).toThrow('End date must be a valid date')
    expect(() => calculateShiftDuration({
      startDate: '2026-12-26', startTime: '08:00', endDate: '2026-12-26', endTime: '8:00',
    })).toThrow('End time must be a valid time')
  })

  test('normalizes weekly off days and enforces working-day rules', () => {
    expect(normalizeWeeklyOffDays(undefined)).toEqual([])
    expect(normalizeWeeklyOffDays(null)).toEqual([])
    expect(normalizeWeeklyOffDays([6, 0, 3])).toEqual([0, 3, 6])
    expect(() => normalizeWeeklyOffDays('0')).toThrow('must be an array')
    expect(() => normalizeWeeklyOffDays([0, 0])).toThrow('duplicates')
    expect(() => normalizeWeeklyOffDays([7])).toThrow('integers from 0 to 6')
    expect(() => normalizeWeeklyOffDays([1.5])).toThrow('integers from 0 to 6')
    expect(() => normalizeWeeklyOffDays([0, 1, 2, 3, 4, 5, 6])).toThrow('At least one day must remain a working day')
  })
})

describe('shift service', () => {
  const service = new ShiftService()

  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('creates a shift with server-calculated duration and defaults', async () => {
    Shift.findOne.mockResolvedValue(null)
    Shift.create.mockImplementation(async (data) => makeRow({ ...data, id: 'shift-new' }))

    const result = await service.createShift({ ...baseInput, totalWorkingMinutes: 9999, isActive: undefined })

    expect(Shift.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Shift A',
      description: 'Morning shift',
      totalWorkingMinutes: 510,
      weeklyOffDays: [0, 6],
      isActive: true,
    }))
    expect(result.totalWorkingMinutes).toBe(510)
    expect(result.totalWorkingHours).toBe(8.5)
    expect(result.weeklyOffDays).toEqual([0, 6])
  })

  test('rejects duplicate shift names case-insensitively before create', async () => {
    Shift.findOne.mockResolvedValue(makeRow())

    await expect(service.createShift({ ...baseInput, name: '  shift a  ' }))
      .rejects.toMatchObject({ statusCode: 409, message: 'Shift "shift a" already exists' })
    expect(Shift.create).not.toHaveBeenCalled()
  })

  test('maps database unique-name races to a conflict response', async () => {
    Shift.findOne.mockResolvedValue(null)
    const error = new Error('duplicate')
    error.name = 'SequelizeUniqueConstraintError'
    Shift.create.mockRejectedValue(error)

    await expect(service.createShift(baseInput))
      .rejects.toMatchObject({ statusCode: 409, message: 'Shift "Shift A" already exists' })
  })

  test('updates a shift, recalculating duration and preserving omitted fields', async () => {
    Shift.findByPk.mockResolvedValue(makeRow())
    Shift.findOne.mockResolvedValue(null)

    const result = await service.updateShift('shift-1', {
      endTime: '18:00',
      weeklyOffDays: [5, 6],
    })

    expect(result.totalWorkingMinutes).toBe(600)
    expect(result.totalWorkingHours).toBe(10)
    expect(result.weeklyOffDays).toEqual([5, 6])
    expect(result.name).toBe('Shift A')
    expect(result.isActive).toBe(true)
  })

  test('allows clearing description and setting inactive on update', async () => {
    Shift.findByPk.mockResolvedValue(makeRow())
    Shift.findOne.mockResolvedValue(null)

    const result = await service.updateShift('shift-1', {
      description: '   ',
      isActive: false,
    })

    expect(result.description).toBeNull()
    expect(result.isActive).toBe(false)
  })

  test('returns 404 for missing update, fetch and delete targets', async () => {
    Shift.findByPk.mockResolvedValue(null)

    await expect(service.updateShift('missing', { name: 'X' })).rejects.toMatchObject({ statusCode: 404 })
    await expect(service.findShiftById('missing')).rejects.toMatchObject({ statusCode: 404 })
    await expect(service.deleteShift('missing')).rejects.toMatchObject({ statusCode: 404 })
  })

  test('deletes an existing shift', async () => {
    const row = makeRow()
    Shift.findByPk.mockResolvedValue(row)

    const result = await service.deleteShift('shift-1')

    expect(row.destroy).toHaveBeenCalled()
    expect(result).toEqual({ id: 'shift-1' })
  })

  test('lists shifts with filters and pagination', async () => {
    Shift.findAndCountAll.mockResolvedValue({ rows: [makeRow()], count: 1 })

    const result = await service.findAllShifts({
      search: 'night',
      isActive: 'true',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      page: '2',
      limit: '10',
    })

    const call = Shift.findAndCountAll.mock.calls[0][0]
    expect(call.limit).toBe(10)
    expect(call.offset).toBe(10)
    expect(call.where.isActive).toBe(true)
    expect(call.where.startDate[Op.gte]).toBe('2026-12-01')
    expect(call.where.startDate[Op.lte]).toBe('2026-12-31')
    expect(call.where[Op.or]).toHaveLength(2)
    expect(result.total).toBe(1)
    expect(result.data[0].totalWorkingHours).toBe(8.5)
  })

  test('rejects a weekly-off update that leaves no working days', async () => {
    Shift.findByPk.mockResolvedValue(makeRow())

    await expect(service.updateShift('shift-1', {
      weeklyOffDays: [0, 1, 2, 3, 4, 5, 6],
    })).rejects.toMatchObject({ statusCode: 400 })
    expect(Shift.findOne).not.toHaveBeenCalled()
  })
})
