const { Op } = require('sequelize')
const { Shift, ShiftSwap, sequelize } = require('../models')
const { AppError, NotFoundError } = require('@aerospace/shared-utils')
const { isValidDateOnly } = require('./shift.service')
const { findAssignableUsers, indexUsers, UUID_PATTERN } = require('./shiftUser.service')
const {
  shiftScheduleResolver,
  SCHEDULE_STATUS,
  scheduleStatus,
  shiftSummary,
} = require('./shiftScheduleResolver.service')
const {
  plain,
  normalizeOptionalText,
  normalizeDateRange,
  normalizeAsOfQuery,
  normalizePagination,
  normalizeStatusFilter,
  lockUsers,
  assertNoScheduleOverlap,
  presentUser,
  userDirectory,
} = require('./shiftScheduleHelpers')
const { recordShiftScheduleAudit } = require('./shiftScheduleAudit.service')

function textIncludes(value, query) {
  return String(value || '').toLowerCase().includes(query)
}

class ShiftSwapService {
  _validateSwapShape(data = {}, options = {}) {
    const user1Id = String(data.user1Id || '').trim()
    const user2Id = String(data.user2Id || '').trim()
    if (!UUID_PATTERN.test(user1Id)) {
      throw new AppError(400, 'A valid first employee is required')
    }
    if (!UUID_PATTERN.test(user2Id)) {
      throw new AppError(400, 'A valid second employee is required')
    }
    if (user1Id === user2Id) {
      throw new AppError(400, 'Employees must be different to swap shifts')
    }
    const { fromDate, toDate } = normalizeDateRange(data, { requireFuture: options.requireFuture })
    const reason = normalizeOptionalText(data.reason, 500, 'Reason')
    return { user1Id, user2Id, fromDate, toDate, reason }
  }

  async _validateUsers(userIds) {
    const activeUsers = await findAssignableUsers()
    const userMap = userDirectory(activeUsers)
    if (userIds.some((id) => !userMap.has(id))) {
      throw new AppError(400, 'Selected employees must be active and assignable')
    }
    return { activeUsers, userMap }
  }

  async _resolveSwapShifts(user1Id, user2Id, fromDate, options = {}) {
    const resolved = await shiftScheduleResolver.resolveEffectiveShifts([user1Id, user2Id], fromDate, options)
    const byUser = new Map(resolved.map((row) => [row.userId, row]))
    const first = byUser.get(user1Id)
    const second = byUser.get(user2Id)
    if (!first?.shiftId || !second?.shiftId) {
      throw new AppError(400, 'Both employees must have a shift assigned on the swap start date')
    }
    if (first.shiftId === second.shiftId) {
      throw new AppError(400, 'Employees must be assigned to different shifts to swap')
    }
    return {
      first,
      second,
      shiftMap: new Map([
        [first.shiftId, first.shift],
        [second.shiftId, second.shift],
      ]),
    }
  }

  async findSwapEmployeeOptions(query = {}) {
    const asOf = normalizeAsOfQuery(query.asOf)
    const activeUsers = await findAssignableUsers()
    const userMap = userDirectory(activeUsers)
    const userIds = activeUsers.map((user) => user.id)
    const options = {}
    if (query.excludeSwapId) {
      if (!UUID_PATTERN.test(String(query.excludeSwapId))) {
        throw new AppError(400, 'A valid swap ID is required')
      }
      options.excludeSwapId = String(query.excludeSwapId)
    }
    const resolved = userIds.length
      ? await shiftScheduleResolver.resolveEffectiveShifts(userIds, asOf, options)
      : []
    const search = String(query.search || '').trim().toLowerCase()

    const rows = resolved.map((row) => ({
      ...presentUser(row.userId, userMap),
      currentShift: row.shift,
      effectiveShiftId: row.shiftId,
      source: row.source,
    }))
    return search
      ? rows.filter((row) => [
          row.name,
          row.email,
          row.employeeCode,
          row.department?.name,
          row.role?.name,
          row.currentShift?.name,
        ].some((value) => textIncludes(value, search)))
      : rows
  }

  async _loadPresented(rows, preloaded = {}) {
    const plainRows = rows.map(plain)
    if (!plainRows.length) return []
    let userMap = preloaded.userMap
    if (!userMap) {
      try {
        userMap = indexUsers(await findAssignableUsers())
      } catch (error) {
        userMap = new Map()
      }
    }
    let shiftMap = preloaded.shiftMap
    if (!shiftMap) {
      const shiftIds = [...new Set(plainRows.flatMap((row) => [row.user1ShiftId, row.user2ShiftId]).filter(Boolean))]
      const shifts = shiftIds.length
        ? await Shift.findAll({ where: { id: { [Op.in]: shiftIds } } })
        : []
      shiftMap = new Map(shifts.map((shift) => [shift.id, plain(shift)]))
    }

    return plainRows.map((row) => ({
      id: row.id,
      type: 'SWAP',
      status: scheduleStatus(row),
      fromDate: row.fromDate,
      toDate: row.toDate,
      reason: row.reason || null,
      user1Id: row.user1Id,
      user2Id: row.user2Id,
      user1: presentUser(row.user1Id, userMap),
      user2: presentUser(row.user2Id, userMap),
      user1ShiftId: row.user1ShiftId,
      user2ShiftId: row.user2ShiftId,
      user1Shift: shiftSummary(shiftMap.get(row.user1ShiftId)),
      user2Shift: shiftSummary(shiftMap.get(row.user2ShiftId)),
      createdBy: row.createdBy || null,
      cancelledAt: row.cancelledAt || null,
      cancelledBy: row.cancelledBy || null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }))
  }

  async findAllSwaps(query = {}) {
    const { page, limit, offset } = normalizePagination(query, 10)
    const rows = await ShiftSwap.findAll({ order: [['createdAt', 'DESC']] })
    const shiftIds = [...new Set(rows.flatMap((row) => [row.user1ShiftId, row.user2ShiftId]))]
    let shiftMap = new Map()
    if (shiftIds.length) {
      const shifts = await Shift.findAll({ where: { id: { [Op.in]: shiftIds } } })
      shiftMap = new Map(shifts.map((shift) => [shift.id, plain(shift)]))
    }
    let userMap
    try {
      userMap = indexUsers(await findAssignableUsers())
    } catch (error) {
      userMap = new Map()
    }
    const presented = await this._loadPresented(rows, { userMap, shiftMap })
    const status = normalizeStatusFilter(query.status)
    const search = String(query.search || '').trim().toLowerCase()
    const dateFrom = isValidDateOnly(query.dateFrom) ? query.dateFrom : null
    const dateTo = isValidDateOnly(query.dateTo) ? query.dateTo : null

    const filtered = presented.filter((row) => {
      if (status && row.status !== status) return false
      if (dateFrom && row.toDate < dateFrom) return false
      if (dateTo && row.fromDate > dateTo) return false
      if (!search) return true
      return [
        row.user1.name,
        row.user1.email,
        row.user1.employeeCode,
        row.user2.name,
        row.user2.email,
        row.user2.employeeCode,
        row.user1Shift?.name,
        row.user2Shift?.name,
        row.reason,
      ].some((value) => textIncludes(value, search))
    })

    return {
      data: filtered.slice(offset, offset + limit),
      total: filtered.length,
      page,
      limit,
    }
  }

  async createSwap(data = {}, actor = {}) {
    const input = this._validateSwapShape(data, { requireFuture: true })
    const { userMap } = await this._validateUsers([input.user1Id, input.user2Id])

    const transaction = await sequelize.transaction()
    let swap
    let shiftMap
    try {
      await lockUsers([input.user1Id, input.user2Id], transaction)
      await assertNoScheduleOverlap({
        userIds: [input.user1Id, input.user2Id],
        fromDate: input.fromDate,
        toDate: input.toDate,
        transaction,
      })
      const resolved = await this._resolveSwapShifts(input.user1Id, input.user2Id, input.fromDate)
      shiftMap = resolved.shiftMap
      swap = await ShiftSwap.create({
        user1Id: input.user1Id,
        user2Id: input.user2Id,
        user1ShiftId: resolved.first.shiftId,
        user2ShiftId: resolved.second.shiftId,
        fromDate: input.fromDate,
        toDate: input.toDate,
        reason: input.reason,
        createdBy: actor.id || null,
      }, { transaction })
      await transaction.commit()
    } catch (error) {
      await transaction.rollback().catch(() => {})
      throw error
    }

    const result = (await this._loadPresented([swap], { userMap, shiftMap }))[0]
    await recordShiftScheduleAudit(actor, 'SWAP_CREATED', {
      swapId: swap.id,
      user1Id: input.user1Id,
      user2Id: input.user2Id,
      user1ShiftId: swap.user1ShiftId,
      user2ShiftId: swap.user2ShiftId,
      fromDate: input.fromDate,
      toDate: input.toDate,
      reason: input.reason,
    })
    return result
  }

  async updateSwap(id, data = {}, actor = {}) {
    const existing = await ShiftSwap.findByPk(id)
    if (!existing) throw new NotFoundError('Shift swap')
    if (scheduleStatus(existing) !== SCHEDULE_STATUS.UPCOMING) {
      throw new AppError(409, 'Only upcoming swaps can be edited')
    }
    const before = {
      user1Id: existing.user1Id,
      user2Id: existing.user2Id,
      user1ShiftId: existing.user1ShiftId,
      user2ShiftId: existing.user2ShiftId,
      fromDate: existing.fromDate,
      toDate: existing.toDate,
      reason: existing.reason || null,
    }
    const oldUserIds = [existing.user1Id, existing.user2Id]

    const input = this._validateSwapShape(data, { requireFuture: true })
    const { userMap } = await this._validateUsers([input.user1Id, input.user2Id])
    const lockIds = [...new Set([...oldUserIds, input.user1Id, input.user2Id])]

    const transaction = await sequelize.transaction()
    let updated
    let shiftMap
    try {
      await lockUsers(lockIds, transaction)
      await assertNoScheduleOverlap({
        userIds: [input.user1Id, input.user2Id],
        fromDate: input.fromDate,
        toDate: input.toDate,
        excludeSwapId: id,
        transaction,
      })
      const resolved = await this._resolveSwapShifts(
        input.user1Id,
        input.user2Id,
        input.fromDate,
        { excludeSwapId: id }
      )
      shiftMap = resolved.shiftMap
      updated = await ShiftSwap.findByPk(id, { transaction })
      if (!updated) throw new NotFoundError('Shift swap')
      await updated.update({
        user1Id: input.user1Id,
        user2Id: input.user2Id,
        user1ShiftId: resolved.first.shiftId,
        user2ShiftId: resolved.second.shiftId,
        fromDate: input.fromDate,
        toDate: input.toDate,
        reason: input.reason,
      }, { transaction })
      await transaction.commit()
    } catch (error) {
      await transaction.rollback().catch(() => {})
      throw error
    }

    const result = (await this._loadPresented([updated], { userMap, shiftMap }))[0]
    await recordShiftScheduleAudit(actor, 'SWAP_UPDATED', {
      swapId: id,
      before,
      after: {
        user1Id: input.user1Id,
        user2Id: input.user2Id,
        user1ShiftId: updated.user1ShiftId,
        user2ShiftId: updated.user2ShiftId,
        fromDate: input.fromDate,
        toDate: input.toDate,
        reason: input.reason,
      },
    })
    return result
  }

  async cancelSwap(id, actor = {}) {
    const transaction = await sequelize.transaction()
    let swap
    try {
      swap = await ShiftSwap.findByPk(id, { transaction })
      if (!swap) throw new NotFoundError('Shift swap')
      if (scheduleStatus(swap) !== SCHEDULE_STATUS.UPCOMING) {
        throw new AppError(409, 'Only upcoming swaps can be cancelled')
      }
      await swap.update({
        cancelledAt: new Date(),
        cancelledBy: actor.id || null,
      }, { transaction })
      await transaction.commit()
    } catch (error) {
      await transaction.rollback().catch(() => {})
      throw error
    }

    const result = (await this._loadPresented([swap]))[0]
    await recordShiftScheduleAudit(actor, 'SWAP_CANCELLED', {
      swapId: id,
      user1Id: swap.user1Id,
      user2Id: swap.user2Id,
      fromDate: swap.fromDate,
      toDate: swap.toDate,
      cancelledAt: swap.cancelledAt,
    })
    return result
  }
}

const shiftSwapService = new ShiftSwapService()

module.exports = {
  ShiftSwapService,
  shiftSwapService,
}
