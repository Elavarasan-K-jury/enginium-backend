const { Op } = require('sequelize')
const { Shift, ShiftRotation, ShiftRotationEmployee, sequelize } = require('../models')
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
} = require('./shiftScheduleHelpers')
const { recordShiftScheduleAudit } = require('./shiftScheduleAudit.service')

async function loadShiftMap(ids) {
  const uniqueIds = [...new Set(ids.filter(Boolean))]
  if (!uniqueIds.length) return new Map()
  const shifts = await Shift.findAll({ where: { id: { [Op.in]: uniqueIds } } })
  return new Map(shifts.map((shift) => [shift.id, plain(shift)]))
}

function textIncludes(value, query) {
  return String(value || '').toLowerCase().includes(query)
}

class ShiftRotationService {
  _validateRotationShape(data = {}, options = {}) {
    const userIds = normalizeUserIds(data.userIds)
    const { fromDate, toDate } = normalizeDateRange(data, { requireFuture: options.requireFuture })
    const fromShiftId = String(data.fromShiftId || '').trim()
    const toShiftId = String(data.toShiftId || '').trim()
    if (!UUID_PATTERN.test(fromShiftId) || !UUID_PATTERN.test(toShiftId)) {
      throw new AppError(400, 'A valid source and target shift are required')
    }
    if (fromShiftId === toShiftId) {
      throw new AppError(400, 'Source and target shifts must be different')
    }
    const remarks = normalizeOptionalText(data.remarks, 500, 'Remarks')
    return { userIds, fromDate, toDate, fromShiftId, toShiftId, remarks }
  }

  async _validateShifts(fromShiftId, toShiftId) {
    const shifts = await Shift.findAll({ where: { id: { [Op.in]: [fromShiftId, toShiftId] } } })
    const shiftMap = new Map(shifts.map((shift) => [shift.id, plain(shift)]))
    const fromShift = shiftMap.get(fromShiftId)
    const toShift = shiftMap.get(toShiftId)
    if (!fromShift || !toShift) throw new AppError(400, 'Selected shifts were not found')
    if (!fromShift.isActive || !toShift.isActive) {
      throw new AppError(400, 'Inactive shifts cannot be used for rotations')
    }
    return { fromShift, toShift, shiftMap }
  }

  async _validateUsers(userIds) {
    const activeUsers = await findAssignableUsers()
    const userMap = userDirectory(activeUsers)
    if (userIds.some((id) => !userMap.has(id))) {
      throw new AppError(400, 'Selected users must be active and assignable')
    }
    return { activeUsers, userMap }
  }

  async _assertUsersOnSourceShift(userIds, fromShiftId, fromDate, fromShift, options = {}) {
    const resolved = await shiftScheduleResolver.resolveEffectiveShifts(userIds, fromDate, {
      ...options,
      fallbackToUpcoming: true,
    })
    const invalid = resolved.filter((row) => row.shiftId !== fromShiftId)
    if (invalid.length > 0) {
      throw new AppError(400, `All selected employees must be assigned to ${fromShift.name} on ${fromDate}`)
    }
  }

  async findRotationGroups(asOfValue) {
    const asOf = normalizeAsOfQuery(asOfValue)
    const activeUsers = await findAssignableUsers()
    const userIds = activeUsers.map((user) => user.id)
    const resolved = userIds.length
      ? await shiftScheduleResolver.resolveEffectiveShifts(userIds, asOf, { fallbackToUpcoming: true })
      : []

    const groups = new Map()
    let unassignedCount = 0
    for (const row of resolved) {
      if (!row.shiftId || !row.shift) {
        unassignedCount++
        continue
      }
      if (!groups.has(row.shiftId)) {
        groups.set(row.shiftId, {
          shiftId: row.shiftId,
          shift: row.shift,
          count: 0,
          employeeIds: [],
        })
      }
      const group = groups.get(row.shiftId)
      group.count++
      group.employeeIds.push(row.userId)
    }

    return {
      asOf,
      totalEmployees: activeUsers.length,
      groups: [...groups.values()].sort((a, b) => (a.shift.name || '').localeCompare(b.shift.name || '')),
      unassignedCount,
    }
  }

  async findRotationEmployees(query = {}) {
    const fromShiftId = String(query.fromShiftId || '').trim()
    if (!UUID_PATTERN.test(fromShiftId)) {
      throw new AppError(400, 'A valid shift is required')
    }
    const asOf = normalizeAsOfQuery(query.asOf || query.fromDate)
    const { page, limit, offset } = normalizePagination(query, 10)
    const activeUsers = await findAssignableUsers()
    const userMap = userDirectory(activeUsers)
    const userIds = activeUsers.map((user) => user.id)
    const options = {}
    if (query.excludeRotationId) {
      if (!UUID_PATTERN.test(String(query.excludeRotationId))) {
        throw new AppError(400, 'A valid rotation ID is required')
      }
      options.excludeRotationId = String(query.excludeRotationId)
    }
    const resolved = userIds.length
      ? await shiftScheduleResolver.resolveEffectiveShifts(userIds, asOf, {
          ...options,
          fallbackToUpcoming: true,
        })
      : []
    const matched = resolved
      .filter((row) => row.shiftId === fromShiftId)
      .map((row) => ({
        ...presentUser(row.userId, userMap),
        currentShift: row.shift,
        source: row.source,
        effectiveFrom: row.effectiveFrom || null,
        isUpcoming: Boolean(row.isUpcoming),
      }))

    const search = String(query.search || '').trim().toLowerCase()
    const filtered = search
      ? matched.filter((row) => [
          row.name,
          row.email,
          row.employeeCode,
          row.department?.name,
          row.role?.name,
          row.currentShift?.name,
        ].some((value) => textIncludes(value, search)))
      : matched

    return {
      data: filtered.slice(offset, offset + limit),
      total: filtered.length,
      page,
      limit,
      asOf,
    }
  }

  async _loadPresented(rows, preloaded = {}) {
    const plainRows = rows.map(plain)
    if (!plainRows.length) return []
    const rotationIds = plainRows.map((row) => row.id)
    const memberships = preloaded.memberships
      ? preloaded.memberships
      : (await ShiftRotationEmployee.findAll({
          where: { rotationId: { [Op.in]: rotationIds } },
          order: [['createdAt', 'ASC']],
        })).map(plain)

    const shiftMap = preloaded.shiftMap || await loadShiftMap(
      plainRows.flatMap((row) => [row.fromShiftId, row.toShiftId])
    )
    let userMap = preloaded.userMap
    if (!userMap) {
      try {
        userMap = indexUsers(await findAssignableUsers())
      } catch (error) {
        userMap = new Map()
      }
    }

    const membershipsByRotation = new Map()
    for (const membership of memberships) {
      const existing = membershipsByRotation.get(membership.rotationId) || []
      existing.push(membership)
      membershipsByRotation.set(membership.rotationId, existing)
    }

    return plainRows.map((row) => {
      const employeeIds = (membershipsByRotation.get(row.id) || []).map((row) => row.userId)
      return {
        id: row.id,
        type: 'ROTATION',
        status: scheduleStatus(row),
        fromShiftId: row.fromShiftId,
        toShiftId: row.toShiftId,
        fromShift: shiftSummary(shiftMap.get(row.fromShiftId)),
        toShift: shiftSummary(shiftMap.get(row.toShiftId)),
        fromDate: row.fromDate,
        toDate: row.toDate,
        remarks: row.remarks || null,
        createdBy: row.createdBy || null,
        cancelledAt: row.cancelledAt || null,
        cancelledBy: row.cancelledBy || null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        employeeIds,
        employees: employeeIds.map((id) => presentUser(id, userMap)),
        employeeCount: employeeIds.length,
      }
    })
  }

  async findAllRotations(query = {}) {
    const { page, limit, offset } = normalizePagination(query, 10)
    const rows = await ShiftRotation.findAll({ order: [['createdAt', 'DESC']] })
    const presented = await this._loadPresented(rows)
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
        row.fromShift?.name,
        row.toShift?.name,
        row.remarks,
        ...row.employees.flatMap((employee) => [employee.name, employee.email, employee.employeeCode]),
      ].some((value) => textIncludes(value, search))
    })

    return {
      data: filtered.slice(offset, offset + limit),
      total: filtered.length,
      page,
      limit,
    }
  }

  async createRotation(data = {}, actor = {}) {
    const input = this._validateRotationShape(data, { requireFuture: true })
    const { fromShift, shiftMap } = await this._validateShifts(input.fromShiftId, input.toShiftId)
    const { userMap } = await this._validateUsers(input.userIds)

    const transaction = await sequelize.transaction()
    let rotation
    try {
      await lockUsers(input.userIds, transaction)
      await assertNoScheduleOverlap({
        userIds: input.userIds,
        fromDate: input.fromDate,
        toDate: input.toDate,
        transaction,
      })
      await this._assertUsersOnSourceShift(input.userIds, input.fromShiftId, input.fromDate, fromShift)

      rotation = await ShiftRotation.create({
        fromShiftId: input.fromShiftId,
        toShiftId: input.toShiftId,
        fromDate: input.fromDate,
        toDate: input.toDate,
        remarks: input.remarks,
        createdBy: actor.id || null,
      }, { transaction })
      await ShiftRotationEmployee.bulkCreate(
        input.userIds.map((userId) => ({ rotationId: rotation.id, userId })),
        { transaction }
      )
      await transaction.commit()
    } catch (error) {
      await transaction.rollback().catch(() => {})
      throw error
    }

    const memberships = input.userIds.map((userId) => ({ rotationId: rotation.id, userId }))
    const result = (await this._loadPresented([rotation], { memberships, shiftMap, userMap }))[0]
    await recordShiftScheduleAudit(actor, 'ROTATION_CREATED', {
      rotationId: rotation.id,
      fromShiftId: input.fromShiftId,
      toShiftId: input.toShiftId,
      fromDate: input.fromDate,
      toDate: input.toDate,
      userIds: input.userIds,
      remarks: input.remarks,
    })
    return result
  }

  async updateRotation(id, data = {}, actor = {}) {
    const existing = await ShiftRotation.findByPk(id)
    if (!existing) throw new NotFoundError('Shift rotation')
    if (scheduleStatus(existing) !== SCHEDULE_STATUS.UPCOMING) {
      throw new AppError(409, 'Only upcoming rotations can be edited')
    }

    const oldEmployees = await ShiftRotationEmployee.findAll({
      where: { rotationId: id },
      attributes: ['userId'],
    })
    const oldUserIds = oldEmployees.map((row) => row.userId)
    const before = {
      fromShiftId: existing.fromShiftId,
      toShiftId: existing.toShiftId,
      fromDate: existing.fromDate,
      toDate: existing.toDate,
      remarks: existing.remarks || null,
      userIds: oldUserIds,
    }

    const input = this._validateRotationShape(data, { requireFuture: true })
    const { fromShift, shiftMap } = await this._validateShifts(input.fromShiftId, input.toShiftId)
    const { userMap } = await this._validateUsers(input.userIds)
    const lockIds = [...new Set([...oldUserIds, ...input.userIds])]

    const transaction = await sequelize.transaction()
    let updated
    try {
      await lockUsers(lockIds, transaction)
      await assertNoScheduleOverlap({
        userIds: input.userIds,
        fromDate: input.fromDate,
        toDate: input.toDate,
        excludeRotationId: id,
        transaction,
      })
      await this._assertUsersOnSourceShift(
        input.userIds,
        input.fromShiftId,
        input.fromDate,
        fromShift,
        { excludeRotationId: id }
      )

      updated = await ShiftRotation.findByPk(id, { transaction })
      if (!updated) throw new NotFoundError('Shift rotation')
      await updated.update({
        fromShiftId: input.fromShiftId,
        toShiftId: input.toShiftId,
        fromDate: input.fromDate,
        toDate: input.toDate,
        remarks: input.remarks,
      }, { transaction })
      await ShiftRotationEmployee.destroy({ where: { rotationId: id }, transaction })
      await ShiftRotationEmployee.bulkCreate(
        input.userIds.map((userId) => ({ rotationId: id, userId })),
        { transaction }
      )
      await transaction.commit()
    } catch (error) {
      await transaction.rollback().catch(() => {})
      throw error
    }

    const memberships = input.userIds.map((userId) => ({ rotationId: id, userId }))
    const result = (await this._loadPresented([updated], { memberships, shiftMap, userMap }))[0]
    await recordShiftScheduleAudit(actor, 'ROTATION_UPDATED', {
      rotationId: id,
      before,
      after: {
        fromShiftId: input.fromShiftId,
        toShiftId: input.toShiftId,
        fromDate: input.fromDate,
        toDate: input.toDate,
        remarks: input.remarks,
        userIds: input.userIds,
      },
    })
    return result
  }

  async cancelRotation(id, actor = {}) {
    const transaction = await sequelize.transaction()
    let rotation
    try {
      rotation = await ShiftRotation.findByPk(id, { transaction })
      if (!rotation) throw new NotFoundError('Shift rotation')
      if (scheduleStatus(rotation) !== SCHEDULE_STATUS.UPCOMING) {
        throw new AppError(409, 'Only upcoming rotations can be cancelled')
      }
      await rotation.update({
        cancelledAt: new Date(),
        cancelledBy: actor.id || null,
      }, { transaction })
      await transaction.commit()
    } catch (error) {
      await transaction.rollback().catch(() => {})
      throw error
    }

    const result = (await this._loadPresented([rotation]))[0]
    await recordShiftScheduleAudit(actor, 'ROTATION_CANCELLED', {
      rotationId: id,
      fromShiftId: rotation.fromShiftId,
      toShiftId: rotation.toShiftId,
      fromDate: rotation.fromDate,
      toDate: rotation.toDate,
      cancelledAt: rotation.cancelledAt,
    })
    return result
  }
}

const shiftRotationService = new ShiftRotationService()

module.exports = {
  ShiftRotationService,
  shiftRotationService,
}
