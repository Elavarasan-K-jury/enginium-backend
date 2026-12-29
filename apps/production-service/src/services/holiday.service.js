const { Op, fn, col, where, and } = require('sequelize')
const { Holiday } = require('../models')
const { AppError, NotFoundError } = require('@aerospace/shared-utils')
const { isValidDateOnly } = require('./shift.service')
const { todayDateOnly } = require('./shiftScheduleResolver.service')

const HOLIDAY_NAME_MAX = 150
const MAX_BULK_HOLIDAYS = 2000
const YEAR_PATTERN = /^\d{4}$/

function plain(record) {
  return record && typeof record.toJSON === 'function' ? record.toJSON() : { ...(record || {}) }
}

function normalizeHolidayName(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ')
  if (!name) throw new AppError(400, 'Holiday name is required')
  if (name.length > HOLIDAY_NAME_MAX) {
    throw new AppError(400, `Holiday name must be ${HOLIDAY_NAME_MAX} characters or fewer`)
  }
  return name
}

function normalizeHolidayDate(value) {
  const date = String(value ?? '').trim()
  if (!isValidDateOnly(date)) {
    throw new AppError(400, 'Holiday date must be a valid date in YYYY-MM-DD format')
  }
  return date
}

function normalizeYear(value) {
  const year = Number(value)
  if (!Number.isInteger(year) || year < 1900 || year > 9999) {
    throw new AppError(400, 'Year must be a valid four-digit year')
  }
  return year
}

function parseYearQuery(value, today = todayDateOnly()) {
  if (value === undefined || value === null || value === '') return Number(today.slice(0, 4))
  const raw = String(value).trim()
  if (!YEAR_PATTERN.test(raw)) throw new AppError(400, 'Year must be a valid four-digit year')
  return normalizeYear(raw)
}

function holidayYear(date) {
  return Number(String(date).slice(0, 4))
}

function yearRule(year, today = todayDateOnly()) {
  const normalizedYear = normalizeYear(year)
  const currentYear = Number(today.slice(0, 4))
  if (normalizedYear < currentYear) {
    return {
      year: normalizedYear,
      editable: false,
      reason: 'Past year holidays are view-only',
    }
  }
  if (normalizedYear === currentYear) {
    return { year: normalizedYear, editable: true, reason: null }
  }
  if (normalizedYear === currentYear + 1) {
    const windowStart = `${currentYear}-12-25`
    const windowEnd = `${currentYear}-12-31`
    if (today >= windowStart && today <= windowEnd) {
      return { year: normalizedYear, editable: true, reason: null }
    }
    return {
      year: normalizedYear,
      editable: false,
      reason: `${normalizedYear} holidays can only be added between December 25 and December 31, ${currentYear}`,
    }
  }
  return {
    year: normalizedYear,
    editable: false,
    reason: `${normalizedYear} holidays cannot be managed yet. Only ${currentYear} and ${currentYear + 1} holidays are eligible.`,
  }
}

function assertYearEditable(year, today = todayDateOnly()) {
  const rule = yearRule(year, today)
  if (!rule.editable) throw new AppError(400, rule.reason)
  return rule
}

function presentHoliday(record) {
  const row = plain(record)
  return {
    id: row.id,
    name: row.name,
    date: row.date,
    year: holidayYear(row.date),
    createdBy: row.createdBy || null,
    updatedBy: row.updatedBy || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function holidayKey(name, date) {
  return `${String(name).trim().toLowerCase()}::${date}`
}

class HolidayService {
  async getYearMetadata(today = todayDateOnly()) {
    const rows = await Holiday.findAll({ attributes: ['date'], raw: true })
    const yearCounts = {}
    for (const row of rows) {
      const year = holidayYear(row.date)
      if (!Number.isFinite(year)) continue
      yearCounts[year] = (yearCounts[year] || 0) + 1
    }
    const years = Object.keys(yearCounts).map(Number).sort((a, b) => a - b)
    const currentYear = Number(today.slice(0, 4))
    const nextYear = currentYear + 1
    const nextYearRule = yearRule(nextYear, today)
    const editableYears = [currentYear, nextYear].filter((year) => yearRule(year, today).editable)
    return {
      today,
      currentYear,
      nextYear,
      nextYearWindowOpen: nextYearRule.editable,
      nextYearWindowStart: `${currentYear}-12-25`,
      nextYearWindowEnd: `${currentYear}-12-31`,
      editableYears,
      years,
      yearCounts,
    }
  }

  async findAllHolidays(query = {}) {
    const year = parseYearQuery(query.year)
    const search = String(query.search ?? '').trim()
    const page = Math.max(1, parseInt(query.page, 10) || 1)
    const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || 50))
    const conditions = [
      { date: { [Op.gte]: `${year}-01-01`, [Op.lte]: `${year}-12-31` } },
    ]
    if (search) conditions.push({ name: { [Op.iLike]: `%${search}%` } })
    const { rows, count } = await Holiday.findAndCountAll({
      where: and(...conditions),
      order: [['date', 'ASC'], ['name', 'ASC']],
      offset: (page - 1) * limit,
      limit,
    })
    return { data: rows.map(presentHoliday), total: count, page, limit }
  }

  async findHolidaysForYear(query = {}) {
    const year = parseYearQuery(query.year)
    const rows = await Holiday.findAll({
      where: {
        date: {
          [Op.gte]: `${year}-01-01`,
          [Op.lte]: `${year}-12-31`,
        },
      },
      order: [['date', 'ASC'], ['name', 'ASC']],
    })
    return { year, holidays: rows.map(presentHoliday) }
  }

  async findDuplicate(name, date, excludeId = null) {
    const conditions = [
      where(fn('lower', col('name')), name.toLowerCase()),
      { date },
    ]
    if (excludeId) conditions.push({ id: { [Op.ne]: excludeId } })
    return Holiday.findOne({
      where: and(...conditions),
      attributes: ['id'],
    })
  }

  async createHoliday(data = {}, actorId = null) {
    const name = normalizeHolidayName(data.name)
    const date = normalizeHolidayDate(data.date)
    assertYearEditable(holidayYear(date))
    const duplicate = await this.findDuplicate(name, date)
    if (duplicate) {
      throw new AppError(409, `Holiday "${name}" on ${date} already exists`)
    }
    try {
      const holiday = await Holiday.create({
        name,
        date,
        createdBy: actorId || null,
        updatedBy: actorId || null,
      })
      return presentHoliday(holiday)
    } catch (error) {
      if (error?.name === 'SequelizeUniqueConstraintError') {
        throw new AppError(409, `Holiday "${name}" on ${date} already exists`)
      }
      throw error
    }
  }

  async updateHoliday(id, data = {}, actorId = null) {
    const holiday = await Holiday.findByPk(id)
    if (!holiday) throw new NotFoundError('Holiday')
    assertYearEditable(holidayYear(holiday.date))
    const name = data.name !== undefined ? normalizeHolidayName(data.name) : holiday.name
    const date = data.date !== undefined ? normalizeHolidayDate(data.date) : holiday.date
    assertYearEditable(holidayYear(date))
    const duplicate = await this.findDuplicate(name, date, holiday.id)
    if (duplicate) {
      throw new AppError(409, `Holiday "${name}" on ${date} already exists`)
    }
    try {
      await holiday.update({ name, date, updatedBy: actorId || null })
      return presentHoliday(holiday)
    } catch (error) {
      if (error?.name === 'SequelizeUniqueConstraintError') {
        throw new AppError(409, `Holiday "${name}" on ${date} already exists`)
      }
      throw error
    }
  }

  async deleteHoliday(id) {
    const holiday = await Holiday.findByPk(id)
    if (!holiday) throw new NotFoundError('Holiday')
    assertYearEditable(holidayYear(holiday.date))
    await holiday.destroy()
    return { id }
  }

  async bulkUpload(data = {}, actorId = null) {
    if (!Array.isArray(data.holidays) || data.holidays.length === 0) {
      throw new AppError(400, 'At least one holiday row is required')
    }
    if (data.holidays.length > MAX_BULK_HOLIDAYS) {
      throw new AppError(400, `No more than ${MAX_BULK_HOLIDAYS} holidays can be uploaded at once`)
    }

    const parsedRows = data.holidays.map((row, index) => {
      const line = index + 1
      try {
        return {
          line,
          name: normalizeHolidayName(row?.name),
          date: normalizeHolidayDate(row?.date),
        }
      } catch (error) {
        throw new AppError(400, `Row ${line}: ${error.message}`)
      }
    })
    const rowYears = [...new Set(parsedRows.map((row) => holidayYear(row.date)))]
    if (data.year !== undefined && data.year !== null && data.year !== '') {
      const year = normalizeYear(data.year)
      const mismatched = parsedRows.find((row) => holidayYear(row.date) !== year)
      if (mismatched) {
        throw new AppError(400, `Row ${mismatched.line}: Holiday date ${mismatched.date} does not belong to ${year}`)
      }
      return this._bulkUploadYear(year, parsedRows, actorId)
    }
    if (rowYears.length !== 1) {
      throw new AppError(400, 'All holidays in one upload must belong to the same year')
    }
    return this._bulkUploadYear(rowYears[0], parsedRows, actorId)
  }

  async _bulkUploadYear(year, parsedRows, actorId = null) {
    const rows = parsedRows
    assertYearEditable(year)

    const existingRows = await Holiday.findAll({
      where: {
        date: {
          [Op.gte]: `${year}-01-01`,
          [Op.lte]: `${year}-12-31`,
        },
      },
      attributes: ['name', 'date'],
      raw: true,
    })
    const existingKeys = new Set(existingRows.map((row) => holidayKey(row.name, row.date)))

    const seenKeys = new Set()
    const pending = []
    const skipped = []
    for (const row of rows) {
      const key = holidayKey(row.name, row.date)
      if (seenKeys.has(key)) {
        skipped.push({ name: row.name, date: row.date, reason: 'Duplicate holiday in file' })
        continue
      }
      seenKeys.add(key)
      if (existingKeys.has(key)) {
        skipped.push({ name: row.name, date: row.date, reason: 'Holiday already exists' })
        continue
      }
      pending.push(row)
    }

    const created = []
    for (const row of pending) {
      try {
        const holiday = await Holiday.create({
          name: row.name,
          date: row.date,
          createdBy: actorId || null,
          updatedBy: actorId || null,
        })
        created.push(presentHoliday(holiday))
      } catch (error) {
        if (error?.name === 'SequelizeUniqueConstraintError') {
          skipped.push({ name: row.name, date: row.date, reason: 'Holiday already exists' })
          continue
        }
        throw error
      }
    }

    return {
      year,
      created,
      createdCount: created.length,
      skipped,
      skippedCount: skipped.length,
      totalRows: rows.length,
    }
  }
}

const holidayService = new HolidayService()

module.exports = {
  HolidayService,
  holidayService,
  normalizeHolidayName,
  normalizeHolidayDate,
  normalizeYear,
  parseYearQuery,
  holidayYear,
  yearRule,
  assertYearEditable,
  presentHoliday,
  holidayKey,
  HOLIDAY_NAME_MAX,
  MAX_BULK_HOLIDAYS,
}
