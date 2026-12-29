jest.mock('../../models', () => ({
  Holiday: {
    findAll: jest.fn(),
    findAndCountAll: jest.fn(),
    findOne: jest.fn(),
    findByPk: jest.fn(),
    create: jest.fn(),
  },
}))

jest.mock('../shiftScheduleResolver.service', () => ({
  todayDateOnly: jest.fn(() => '2026-12-28'),
}))

const { Op } = require('sequelize')
const { Holiday } = require('../../models')
const {
  holidayService,
  yearRule,
  holidayKey,
} = require('../holiday.service')

const HOLIDAY_ID = '11111111-1111-4111-8111-111111111111'

function storedHoliday(values = {}) {
  return {
    id: HOLIDAY_ID,
    name: 'New Year\'s Day',
    date: '2027-01-01',
    createdBy: null,
    updatedBy: null,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
    ...values,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  Holiday.findAll.mockResolvedValue([])
  Holiday.findAndCountAll.mockResolvedValue({ rows: [], count: 0 })
  Holiday.findOne.mockResolvedValue(null)
})

describe('holiday year rules', () => {
  test('allows current year and next year only during December 25-31', () => {
    expect(yearRule(2026, '2026-12-28')).toMatchObject({ editable: true })
    expect(yearRule(2027, '2026-12-24')).toMatchObject({ editable: false })
    expect(yearRule(2027, '2026-12-25')).toMatchObject({ editable: true })
    expect(yearRule(2027, '2026-12-31')).toMatchObject({ editable: true })
    expect(yearRule(2028, '2026-12-28')).toMatchObject({ editable: false })
  })

  test('past years are view-only', () => {
    expect(yearRule(2025, '2026-12-28')).toMatchObject({
      editable: false,
      reason: 'Past year holidays are view-only',
    })
  })

  test('returns only existing years sorted for dynamic tabs', async () => {
    Holiday.findAll.mockResolvedValue([
      { date: '2027-03-01' },
      { date: '2028-01-01' },
      { date: '2027-01-01' },
    ])

    const result = await holidayService.getYearMetadata()

    expect(result).toEqual({
      today: '2026-12-28',
      currentYear: 2026,
      nextYear: 2027,
      nextYearWindowOpen: true,
      nextYearWindowStart: '2026-12-25',
      nextYearWindowEnd: '2026-12-31',
      editableYears: [2026, 2027],
      years: [2027, 2028],
      yearCounts: { 2027: 2, 2028: 1 },
    })
  })
})

describe('holiday CRUD', () => {
  test('lists holidays filtered by year and search with pagination', async () => {
    Holiday.findAndCountAll.mockResolvedValue({ rows: [storedHoliday()], count: 1 })

    const result = await holidayService.findAllHolidays({ year: '2027', search: 'new year', page: '2', limit: '25' })

    expect(Holiday.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      offset: 25,
      limit: 25,
      order: [['date', 'ASC'], ['name', 'ASC']],
    }))
    expect(result).toEqual({
      total: 1,
      page: 2,
      limit: 25,
      data: [expect.objectContaining({
        id: HOLIDAY_ID,
        name: 'New Year\'s Day',
        date: '2027-01-01',
        year: 2027,
      })],
    })
  })

  test('returns the complete calendar list for a year sorted by date and name', async () => {
    Holiday.findAll.mockResolvedValue([
      storedHoliday({ id: 'h1', name: 'Republic Day', date: '2027-01-26' }),
      storedHoliday({ id: 'h2', name: 'New Year Day', date: '2027-01-01' }),
    ])

    const result = await holidayService.findHolidaysForYear({ year: '2027' })

    expect(Holiday.findAll).toHaveBeenCalledWith({
      where: {
        date: {
          [Op.gte]: '2027-01-01',
          [Op.lte]: '2027-12-31',
        },
      },
      order: [['date', 'ASC'], ['name', 'ASC']],
    })
    expect(result).toMatchObject({
      year: 2027,
      holidays: [
        { id: 'h1', name: 'Republic Day', date: '2027-01-26', year: 2027 },
        { id: 'h2', name: 'New Year Day', date: '2027-01-01', year: 2027 },
      ],
    })
  })

  test('creates a holiday in the next year while the window is open', async () => {
    Holiday.create.mockImplementation(async (values) => storedHoliday(values))

    const result = await holidayService.createHoliday({ name: '  New Year\'s Day  ', date: '2027-01-01' }, HOLIDAY_ID)

    expect(Holiday.findOne).toHaveBeenCalled()
    expect(Holiday.create).toHaveBeenCalledWith({
      name: 'New Year\'s Day',
      date: '2027-01-01',
      createdBy: HOLIDAY_ID,
      updatedBy: HOLIDAY_ID,
    })
    expect(result).toMatchObject({ name: 'New Year\'s Day', date: '2027-01-01', year: 2027 })
  })

  test('rejects duplicate name and date and years beyond next year', async () => {
    Holiday.findOne.mockResolvedValue({ id: 'existing' })
    await expect(holidayService.createHoliday({ name: 'New Year\'s Day', date: '2027-01-01' }))
      .rejects.toMatchObject({ statusCode: 409 })

    Holiday.findOne.mockResolvedValue(null)
    await expect(holidayService.createHoliday({ name: 'Future Day', date: '2028-01-01' }))
      .rejects.toMatchObject({ statusCode: 400 })
    expect(Holiday.create).not.toHaveBeenCalled()
  })

  test('allows changing name and date only for editable years', async () => {
    const holiday = storedHoliday()
    Holiday.findByPk.mockResolvedValue(holiday)
    const update = jest.fn()
    holiday.update = update.mockImplementation(async (values) => {
      Object.assign(holiday, values)
    })

    const result = await holidayService.updateHoliday(HOLIDAY_ID, { name: 'New Year Day', date: '2027-01-02' }, HOLIDAY_ID)

    expect(update).toHaveBeenCalledWith({ name: 'New Year Day', date: '2027-01-02', updatedBy: HOLIDAY_ID })
    expect(result).toMatchObject({ name: 'New Year Day', date: '2027-01-02' })
  })

  test('blocks edits and deletion for past years', async () => {
    const past = storedHoliday({ date: '2025-01-01' })
    past.update = jest.fn()
    past.destroy = jest.fn()
    Holiday.findByPk.mockResolvedValue(past)

    await expect(holidayService.updateHoliday(HOLIDAY_ID, { name: 'Changed' }))
      .rejects.toMatchObject({ statusCode: 400, message: 'Past year holidays are view-only' })
    await expect(holidayService.deleteHoliday(HOLIDAY_ID))
      .rejects.toMatchObject({ statusCode: 400, message: 'Past year holidays are view-only' })
    expect(past.update).not.toHaveBeenCalled()
    expect(past.destroy).not.toHaveBeenCalled()
  })

  test('deletes a holiday in an editable year', async () => {
    const holiday = storedHoliday()
    holiday.destroy = jest.fn().mockResolvedValue(undefined)
    Holiday.findByPk.mockResolvedValue(holiday)

    await expect(holidayService.deleteHoliday(HOLIDAY_ID)).resolves.toEqual({ id: HOLIDAY_ID })
    expect(holiday.destroy).toHaveBeenCalled()
  })
})

describe('bulk holiday upload', () => {
  test('validates a single year and creates only unique non-existing rows', async () => {
    Holiday.findAll.mockResolvedValue([
      { name: 'Existing Day', date: '2027-01-02' },
    ])
    Holiday.create.mockImplementation(async (values) => storedHoliday({
      id: `id-${values.date}`,
      ...values,
    }))

    const result = await holidayService.bulkUpload({
      year: 2027,
      holidays: [
        { name: 'New Year\'s Day', date: '2027-01-01' },
        { name: 'new year\'s day', date: '2027-01-01' },
        { name: 'Existing Day', date: '2027-01-02' },
        { name: 'Republic Day', date: '2027-01-03' },
      ],
    }, HOLIDAY_ID)

    expect(Holiday.create).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({
      year: 2027,
      totalRows: 4,
      createdCount: 2,
      skippedCount: 2,
    })
    expect(result.skipped.map((row) => row.reason)).toEqual([
      'Duplicate holiday in file',
      'Holiday already exists',
    ])
  })

  test('rejects rows outside the selected year', async () => {
    await expect(holidayService.bulkUpload({
      year: 2027,
      holidays: [{ name: 'Cross Year', date: '2028-01-01' }],
    })).rejects.toMatchObject({
      statusCode: 400,
      message: 'Row 1: Holiday date 2028-01-01 does not belong to 2027',
    })
    expect(Holiday.create).not.toHaveBeenCalled()
  })

  test('rejects uploads for years beyond next year', async () => {
    await expect(holidayService.bulkUpload({
      year: 2028,
      holidays: [{ name: 'Future Day', date: '2028-01-01' }],
    })).rejects.toMatchObject({ statusCode: 400 })
  })

  test('infers the year from dates when not supplied and rejects mixed years', async () => {
    Holiday.create.mockImplementation(async (values) => storedHoliday({
      id: `id-${values.date}`,
      ...values,
    }))

    const result = await holidayService.bulkUpload({
      holidays: [{ name: 'New Year\'s Day', date: '2027-01-01' }],
    }, HOLIDAY_ID)
    expect(result).toMatchObject({ year: 2027, createdCount: 1 })

    await expect(holidayService.bulkUpload({
      holidays: [
        { name: 'A', date: '2027-01-01' },
        { name: 'B', date: '2028-01-01' },
      ],
    })).rejects.toMatchObject({
      statusCode: 400,
      message: 'All holidays in one upload must belong to the same year',
    })
  })

  test('uses normalized keys for duplicate detection', () => {
    expect(holidayKey(' New Year Day ', '2027-01-01')).toBe('new year day::2027-01-01')
  })
})
