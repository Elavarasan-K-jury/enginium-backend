const { Op } = require('sequelize')
const { ShiftAssignment, Shift, sequelize } = require('../models')
const { AppError, NotFoundError } = require('@aerospace/shared-utils')
const { isValidDateOnly } = require('./shift.service')
const { findAssignableUsers, UUID_PATTERN } = require('./shiftUser.service')
const { shiftScheduleResolver, todayDateOnly } = require('./shiftScheduleResolver.service')
const { MAX_SCHEDULE_USERS } = require('./shiftScheduleHelpers')

function normalizeUserIds(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppError(400, 'At least one user must be selected')
  }
  const userIds = [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))]
  if (userIds.length === 0) throw new AppError(400, 'At least one user must be selected')
  if (userIds.some((id) => !UUID_PATTERN.test(id))) {
    throw new AppError(400, 'Selected users contain an invalid user ID')
  }
  return userIds
}

function validateEffectiveFrom(value) {
  const effectiveFrom = String(value || '').trim()
  if (!isValidDateOnly(effectiveFrom)) {
    throw new AppError(400, 'Effective date must be a valid date in YYYY-MM-DD format')
  }
  if (effectiveFrom < todayDateOnly()) {
    throw new AppError(400, 'Effective date cannot be in the past')
  }
  return effectiveFrom
}

class ShiftAssignmentService {
  async findAssignableUsers() {
    return findAssignableUsers()
  }

  async findCurrentAssignments(query = {}) {
    return shiftScheduleResolver.getAssignmentOverview(query.asOf)
  }

  async findShiftHistory(userId, query = {}) {
    return shiftScheduleResolver.getShiftHistory(userId, query)
  }

  async findEffectiveShifts(query = {}) {
    const raw = Array.isArray(query.userIds)
      ? query.userIds
      : String(query.userIds || '').split(',')
    const userIds = [...new Set(raw.map((id) => String(id || '').trim()).filter(Boolean))]
    if (!userIds.length) throw new AppError(400, 'At least one user must be selected')
    if (userIds.length > MAX_SCHEDULE_USERS) {
      throw new AppError(400, `No more than ${MAX_SCHEDULE_USERS} users can be requested`)
    }
    if (userIds.some((id) => !UUID_PATTERN.test(id))) {
      throw new AppError(400, 'Selected users contain an invalid user ID')
    }
    const assignments = await shiftScheduleResolver.resolveEffectiveShifts(userIds, query.asOf)
    return { asOf: assignments[0]?.asOf || query.asOf || todayDateOnly(), assignments }
  }

  async assignShift(data = {}, actorId = null) {
    const userIds = normalizeUserIds(data.userIds)
    const effectiveFrom = validateEffectiveFrom(data.effectiveFrom)
    const shiftId = String(data.shiftId || '').trim()
    if (!UUID_PATTERN.test(shiftId)) throw new AppError(400, 'A valid shift is required')

    const shift = await Shift.findByPk(shiftId)
    if (!shift) throw new NotFoundError('Shift')
    if (!shift.isActive) throw new AppError(400, 'Inactive shifts cannot be assigned')

    const assignableUsers = await this.findAssignableUsers()
    const assignableIds = new Set(assignableUsers.map((user) => user.id))
    if (userIds.some((id) => !assignableIds.has(id))) {
      throw new AppError(400, 'Selected users must be active and assignable')
    }

    const transaction = await sequelize.transaction()
    try {
      await ShiftAssignment.destroy({
        where: { userId: { [Op.in]: userIds }, effectiveFrom: { [Op.gte]: effectiveFrom } },
        transaction,
      })
      await ShiftAssignment.bulkCreate(
        userIds.map((userId) => ({
          userId,
          shiftId,
          effectiveFrom,
          createdBy: actorId || null,
        })),
        { transaction }
      )
      await transaction.commit()
    } catch (error) {
      await transaction.rollback().catch(() => {})
      if (error?.name === 'SequelizeUniqueConstraintError') {
        throw new AppError(409, 'Shift assignment conflict. Please retry.')
      }
      throw error
    }

    return {
      count: userIds.length,
      userIds,
      shiftId,
      effectiveFrom,
      shift: { id: shift.id, name: shift.name, isActive: shift.isActive },
    }
  }
}

const shiftAssignmentService = new ShiftAssignmentService()

module.exports = {
  ShiftAssignmentService,
  shiftAssignmentService,
  todayDateOnly,
  validateEffectiveFrom,
}
