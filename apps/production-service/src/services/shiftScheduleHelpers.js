const { Op } = require('sequelize')
const { sequelize, ShiftRotation, ShiftRotationEmployee, ShiftSwap } = require('../models')
const { AppError } = require('@aerospace/shared-utils')
const { isValidDateOnly } = require('./shift.service')
const { UUID_PATTERN, indexUsers, fallbackUser } = require('./shiftUser.service')
const { todayDateOnly } = require('./shiftScheduleResolver.service')

const MAX_SCHEDULE_USERS = 500

function plain(record) {
  return record && typeof record.toJSON === 'function' ? record.toJSON() : { ...(record || {}) }
}

function normalizeUserIds(value, label = 'At least one user must be selected') {
  if (!Array.isArray(value)) throw new AppError(400, label)
  const ids = [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))]
  if (ids.length === 0) throw new AppError(400, label)
  if (ids.length > MAX_SCHEDULE_USERS) {
    throw new AppError(400, `No more than ${MAX_SCHEDULE_USERS} users can be selected`)
  }
  if (ids.some((id) => !UUID_PATTERN.test(id))) {
    throw new AppError(400, 'Selected users contain an invalid user ID')
  }
  return ids
}

function normalizeOptionalText(value, maxLength, label) {
  if (value === undefined || value === null) return null
  const text = String(value).trim()
  if (!text) return null
  if (text.length > maxLength) {
    throw new AppError(400, `${label} must be ${maxLength} characters or fewer`)
  }
  return text
}

function normalizeDateRange(data = {}, options = {}) {
  const fromDate = String(data.fromDate || '').trim()
  const toDate = String(data.toDate || '').trim()
  if (!isValidDateOnly(fromDate)) {
    throw new AppError(400, 'From date must be a valid date in YYYY-MM-DD format')
  }
  if (!isValidDateOnly(toDate)) {
    throw new AppError(400, 'To date must be a valid date in YYYY-MM-DD format')
  }
  if (options.requireFuture && fromDate < todayDateOnly()) {
    throw new AppError(400, 'From date cannot be in the past')
  }
  if (toDate < fromDate) {
    throw new AppError(400, 'To date cannot be before From date')
  }
  return { fromDate, toDate }
}

function normalizeAsOfQuery(value) {
  const asOf = value === undefined || value === null || value === '' ? todayDateOnly() : String(value)
  if (!isValidDateOnly(asOf)) {
    throw new AppError(400, 'asOf must be a valid date in YYYY-MM-DD format')
  }
  return asOf
}

function normalizePagination(query = {}, defaultLimit = 10) {
  const page = Math.max(1, parseInt(query.page, 10) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || defaultLimit))
  return { page, limit, offset: (page - 1) * limit }
}

function normalizeStatusFilter(value) {
  const raw = String(value || '').trim().toLowerCase()
  if (!raw) return null
  const map = {
    upcoming: 'Upcoming',
    active: 'Active',
    completed: 'Completed',
    cancelled: 'Cancelled',
    canceled: 'Cancelled',
  }
  return map[raw] || null
}

async function lockUsers(userIds, transaction) {
  const ids = [...new Set(userIds)].sort()
  for (const userId of ids) {
    await sequelize.query(
      'SELECT pg_advisory_xact_lock(hashtext(:key)::bigint)',
      { replacements: { key: `shift-schedule:${userId}` }, transaction }
    )
  }
}

async function assertNoScheduleOverlap({
  userIds,
  fromDate,
  toDate,
  excludeRotationId = null,
  excludeSwapId = null,
  transaction = null,
}) {
  const ids = [...new Set(userIds)]
  const idSet = new Set(ids)
  const conflict = { rotation: null, swap: null }

  const memberships = await ShiftRotationEmployee.findAll({
    where: { userId: { [Op.in]: ids } },
    attributes: ['rotationId', 'userId'],
    transaction,
  })
  const membershipRows = memberships.map(plain)
  const rotationIds = [...new Set(membershipRows.map((row) => row.rotationId))]
  if (rotationIds.length) {
    const rotationWhere = {
      id: { [Op.in]: rotationIds },
      cancelledAt: null,
      fromDate: { [Op.lte]: toDate },
      toDate: { [Op.gte]: fromDate },
    }
    if (excludeRotationId) rotationWhere.id[Op.ne] = excludeRotationId
    const rotations = await ShiftRotation.findAll({
      where: rotationWhere,
      attributes: ['id'],
      transaction,
    })
    const conflictingRotationIds = new Set(rotations.map((row) => row.id))
    if (conflictingRotationIds.size) {
      conflict.rotation = membershipRows.find(
        (row) => idSet.has(row.userId) && conflictingRotationIds.has(row.rotationId)
      ) || null
    }
  }

  const swapWhere = {
    cancelledAt: null,
    fromDate: { [Op.lte]: toDate },
    toDate: { [Op.gte]: fromDate },
    [Op.or]: [{ user1Id: { [Op.in]: ids } }, { user2Id: { [Op.in]: ids } }],
  }
  if (excludeSwapId) swapWhere.id = { [Op.ne]: excludeSwapId }
  const swaps = await ShiftSwap.findAll({
    where: swapWhere,
    attributes: ['id', 'user1Id', 'user2Id', 'fromDate', 'toDate'],
    transaction,
  })
  conflict.swap = swaps.find((row) => idSet.has(row.user1Id) || idSet.has(row.user2Id)) || null

  if (conflict.rotation || conflict.swap) {
    throw new AppError(409, 'Selected employees already have a rotation or swap overlapping these dates')
  }
}

function presentUser(userId, userMap) {
  const user = userMap.get(userId) || fallbackUser(userId)
  return {
    id: user.id,
    name: user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Unknown user',
    email: user.email || null,
    employeeCode: user.employeeCode || null,
    isActive: user.isActive !== false,
    role: user.role || null,
    department: user.department || null,
  }
}

function userDirectory(users) {
  return indexUsers(users)
}

module.exports = {
  MAX_SCHEDULE_USERS,
  plain,
  normalizeUserIds,
  normalizeOptionalText,
  normalizeDateRange,
  normalizeAsOfQuery,
  normalizePagination,
  normalizeStatusFilter,
  lockUsers,
  assertNoScheduleOverlap,
  presentUser,
  userDirectory,
}
