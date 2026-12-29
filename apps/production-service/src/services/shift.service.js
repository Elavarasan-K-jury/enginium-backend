const { Op } = require('sequelize')
const { Shift, sequelize } = require('../models')
const { AppError, NotFoundError } = require('@aerospace/shared-utils')

const MAX_SHIFT_MINUTES = 24 * 60
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/

function isValidDateOnly(value) {
  const match = DATE_PATTERN.exec(String(value || ''))
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
}

function parseDateTimeMinutes(date, time) {
  if (!isValidDateOnly(date)) {
    throw new AppError(400, 'Date must be a valid date in YYYY-MM-DD format')
  }
  if (!TIME_PATTERN.test(String(time || ''))) {
    throw new AppError(400, 'Time must be a valid time in HH:mm format')
  }
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = time.split(':').map(Number)
  return Date.UTC(year, month - 1, day, hours, minutes, 0, 0) / 60000
}

function calculateShiftDuration({ startDate, startTime, endDate, endTime }) {
  if (!isValidDateOnly(startDate)) {
    throw new AppError(400, 'Start date must be a valid date in YYYY-MM-DD format')
  }
  if (!TIME_PATTERN.test(String(startTime || ''))) {
    throw new AppError(400, 'Start time must be a valid time in HH:mm format')
  }
  if (!isValidDateOnly(endDate)) {
    throw new AppError(400, 'End date must be a valid date in YYYY-MM-DD format')
  }
  if (!TIME_PATTERN.test(String(endTime || ''))) {
    throw new AppError(400, 'End time must be a valid time in HH:mm format')
  }
  const start = parseDateTimeMinutes(startDate, startTime)
  const end = parseDateTimeMinutes(endDate, endTime)
  const minutes = end - start
  if (minutes <= 0) {
    throw new AppError(400, 'Shift end date and time must be after start date and time')
  }
  if (minutes > MAX_SHIFT_MINUTES) {
    throw new AppError(400, 'Shift duration cannot exceed 24 hours')
  }
  return minutes
}

function normalizeWeeklyOffDays(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) {
    throw new AppError(400, 'Weekly off days must be an array')
  }
  if (value.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new AppError(400, 'Weekly off days must contain only integers from 0 to 6')
  }
  if (new Set(value).size !== value.length) {
    throw new AppError(400, 'Weekly off days must not contain duplicates')
  }
  if (value.length >= 7) {
    throw new AppError(400, 'At least one day must remain a working day')
  }
  return [...value].sort((a, b) => a - b)
}

function roundHours(minutes) {
  return Math.round((Number(minutes || 0) / 60) * 100) / 100
}

function presentShift(shift) {
  const plain = typeof shift.toJSON === 'function' ? shift.toJSON() : { ...shift }
  return {
    ...plain,
    weeklyOffDays: Array.isArray(plain.weeklyOffDays) ? plain.weeklyOffDays : [],
    totalWorkingHours: roundHours(plain.totalWorkingMinutes),
  }
}

function cleanName(value) {
  return String(value ?? '').trim()
}

function cleanDescription(value) {
  const trimmed = String(value ?? '').trim()
  return trimmed || null
}

function parseBooleanFilter(value) {
  if (value === undefined || value === null || value === '') return undefined
  if (value === true || value === 'true') return true
  if (value === false || value === 'false') return false
  return undefined
}

class ShiftService {
  async assertUniqueName(name, excludeId = null) {
    const conditions = [sequelize.where(sequelize.fn('lower', sequelize.col('name')), name.toLowerCase())]
    if (excludeId) conditions.push({ id: { [Op.ne]: excludeId } })
    const existing = await Shift.findOne({
      where: { [Op.and]: conditions },
      attributes: ['id'],
    })
    if (existing) throw new AppError(409, `Shift "${name}" already exists`)
  }

  async createShift(data) {
    const name = cleanName(data.name)
    if (!name) throw new AppError(400, 'Shift name is required')
    const description = cleanDescription(data.description)
    const weeklyOffDays = normalizeWeeklyOffDays(data.weeklyOffDays)
    const totalWorkingMinutes = calculateShiftDuration(data)
    await this.assertUniqueName(name)
    try {
      const shift = await Shift.create({
        name,
        description,
        startDate: data.startDate,
        startTime: data.startTime,
        endDate: data.endDate,
        endTime: data.endTime,
        totalWorkingMinutes,
        weeklyOffDays,
        isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
      })
      return presentShift(shift)
    } catch (error) {
      if (error?.name === 'SequelizeUniqueConstraintError') {
        throw new AppError(409, `Shift "${name}" already exists`)
      }
      throw error
    }
  }

  async findAllShifts(query = {}) {
    const where = {}
    const search = cleanName(query.search)
    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { description: { [Op.iLike]: `%${search}%` } },
      ]
    }
    const isActive = parseBooleanFilter(query.isActive)
    if (isActive !== undefined) where.isActive = isActive
    if (isValidDateOnly(query.dateFrom) || isValidDateOnly(query.dateTo)) {
      where.startDate = {}
      if (isValidDateOnly(query.dateFrom)) where.startDate[Op.gte] = query.dateFrom
      if (isValidDateOnly(query.dateTo)) where.startDate[Op.lte] = query.dateTo
    }
    const page = Math.max(1, parseInt(query.page, 10) || 1)
    const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || 50))
    const { rows, count } = await Shift.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      offset: (page - 1) * limit,
      limit,
    })
    return { data: rows.map(presentShift), total: count, page, limit }
  }

  async findShiftById(id) {
    const shift = await Shift.findByPk(id)
    if (!shift) throw new NotFoundError('Shift')
    return presentShift(shift)
  }

  async updateShift(id, data) {
    const shift = await Shift.findByPk(id)
    if (!shift) throw new NotFoundError('Shift')
    const name = data.name !== undefined ? cleanName(data.name) : shift.name
    if (!name) throw new AppError(400, 'Shift name is required')
    const description = data.description !== undefined ? cleanDescription(data.description) : shift.description
    const merged = {
      startDate: data.startDate !== undefined ? data.startDate : shift.startDate,
      startTime: data.startTime !== undefined ? data.startTime : shift.startTime,
      endDate: data.endDate !== undefined ? data.endDate : shift.endDate,
      endTime: data.endTime !== undefined ? data.endTime : shift.endTime,
    }
    const totalWorkingMinutes = calculateShiftDuration(merged)
    const weeklyOffDays = data.weeklyOffDays !== undefined
      ? normalizeWeeklyOffDays(data.weeklyOffDays)
      : normalizeWeeklyOffDays(shift.weeklyOffDays || [])
    const isActive = data.isActive !== undefined ? Boolean(data.isActive) : shift.isActive
    await this.assertUniqueName(name, id)
    try {
      await shift.update({
        name,
        description,
        ...merged,
        totalWorkingMinutes,
        weeklyOffDays,
        isActive,
      })
      return presentShift(shift)
    } catch (error) {
      if (error?.name === 'SequelizeUniqueConstraintError') {
        throw new AppError(409, `Shift "${name}" already exists`)
      }
      throw error
    }
  }

  async deleteShift(id) {
    const shift = await Shift.findByPk(id)
    if (!shift) throw new NotFoundError('Shift')
    await shift.destroy()
    return { id }
  }
}

const shiftService = new ShiftService()

module.exports = {
  ShiftService,
  shiftService,
  calculateShiftDuration,
  normalizeWeeklyOffDays,
  isValidDateOnly,
  roundHours,
  MAX_SHIFT_MINUTES,
}
