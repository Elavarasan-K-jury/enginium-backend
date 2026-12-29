const { Op } = require('sequelize')
const { ShiftAssignment, ShiftRotation, ShiftRotationEmployee, ShiftSwap, Shift } = require('../models')
const { AppError } = require('@aerospace/shared-utils')
const { isValidDateOnly } = require('./shift.service')
const { UUID_PATTERN, findAssignableUsers, indexUsers, fallbackUser } = require('./shiftUser.service')

const SCHEDULE_STATUS = {
  UPCOMING: 'Upcoming',
  ACTIVE: 'Active',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
}

const SCHEDULE_SOURCE = {
  PERMANENT: 'PERMANENT',
  ROTATION: 'ROTATION',
  SWAP: 'SWAP',
}

function plain(record) {
  return record && typeof record.toJSON === 'function' ? record.toJSON() : { ...(record || {}) }
}

function todayDateOnly(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function addDays(dateOnly, days) {
  if (!isValidDateOnly(dateOnly)) return null
  const [year, month, day] = dateOnly.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function scheduleStatus(record, asOf = todayDateOnly()) {
  const row = plain(record)
  if (row.cancelledAt) return SCHEDULE_STATUS.CANCELLED
  if (row.toDate < asOf) return SCHEDULE_STATUS.COMPLETED
  if (row.fromDate > asOf) return SCHEDULE_STATUS.UPCOMING
  return SCHEDULE_STATUS.ACTIVE
}

function shiftSummary(shift) {
  if (!shift) return null
  const row = plain(shift)
  return {
    id: row.id,
    name: row.name,
    startDate: row.startDate,
    startTime: row.startTime,
    endDate: row.endDate,
    endTime: row.endTime,
    isActive: row.isActive,
  }
}

function compareCreatedAt(a, b) {
  const left = a?.createdAt ? new Date(a.createdAt).getTime() : 0
  const right = b?.createdAt ? new Date(b.createdAt).getTime() : 0
  return left - right
}

function pickLatestAssignment(rows, date) {
  let selected = null
  for (const row of rows) {
    if (row.effectiveFrom > date) continue
    if (!selected
      || row.effectiveFrom > selected.effectiveFrom
      || (row.effectiveFrom === selected.effectiveFrom && compareCreatedAt(row, selected) >= 0)) {
      selected = row
    }
  }
  return selected
}

function pickOverride(rows, date) {
  let selected = null
  for (const row of rows) {
    if (row.fromDate <= date && row.toDate >= date) selected = row
  }
  return selected
}

class ShiftScheduleResolverService {
  _normalizeAsOf(value) {
    const asOf = value === undefined || value === null || value === '' ? todayDateOnly() : String(value)
    if (!isValidDateOnly(asOf)) {
      throw new AppError(400, 'asOf must be a valid date in YYYY-MM-DD format')
    }
    return asOf
  }

  async _findShifts(shiftIds) {
    const ids = [...new Set(shiftIds.filter(Boolean))]
    if (!ids.length) return new Map()
    const rows = await Shift.findAll({ where: { id: { [Op.in]: ids } } })
    return new Map(rows.map((row) => [row.id, plain(row)]))
  }

  async _findOverridesForUsers(userIds, asOf, options = {}) {
    const ids = [...new Set(userIds.filter(Boolean))]
    const result = new Map()
    if (!ids.length) return result

    const memberships = await ShiftRotationEmployee.findAll({
      where: { userId: { [Op.in]: ids } },
      order: [['createdAt', 'ASC']],
    })
    const rotationIds = [...new Set(memberships.map((row) => row.rotationId))]
    const rotationWhere = {
      id: rotationIds.length ? { [Op.in]: rotationIds } : { [Op.in]: [] },
      cancelledAt: null,
      fromDate: { [Op.lte]: asOf },
      toDate: { [Op.gte]: asOf },
    }
    if (options.excludeRotationId) {
      rotationWhere.id = { [Op.and]: [rotationWhere.id, { [Op.ne]: options.excludeRotationId }] }
    }
    const rotations = rotationIds.length
      ? await ShiftRotation.findAll({
          where: rotationWhere,
          order: [['createdAt', 'ASC']],
        })
      : []
    const rotationMap = new Map(rotations.map((row) => [row.id, row]))
    for (const membership of memberships) {
      const rotation = rotationMap.get(membership.rotationId)
      if (!rotation) continue
      const existing = result.get(membership.userId) || []
      existing.push({
        scheduleId: rotation.id,
        scheduleType: SCHEDULE_SOURCE.ROTATION,
        fromDate: rotation.fromDate,
        toDate: rotation.toDate,
        originalShiftId: rotation.fromShiftId,
        overrideShiftId: rotation.toShiftId,
        remarks: rotation.remarks || null,
        createdAt: rotation.createdAt,
      })
      result.set(membership.userId, existing)
    }

    const swapWhere = {
      cancelledAt: null,
      fromDate: { [Op.lte]: asOf },
      toDate: { [Op.gte]: asOf },
      [Op.or]: [{ user1Id: { [Op.in]: ids } }, { user2Id: { [Op.in]: ids } }],
    }
    if (options.excludeSwapId) {
      swapWhere.id = { [Op.ne]: options.excludeSwapId }
    }
    const swaps = await ShiftSwap.findAll({
      where: swapWhere,
      order: [['createdAt', 'ASC']],
    })
    for (const swap of swaps) {
      if (ids.includes(swap.user1Id)) {
        const existing = result.get(swap.user1Id) || []
        existing.push({
          scheduleId: swap.id,
          scheduleType: SCHEDULE_SOURCE.SWAP,
          fromDate: swap.fromDate,
          toDate: swap.toDate,
          originalShiftId: swap.user1ShiftId,
          overrideShiftId: swap.user2ShiftId,
          counterpartUserId: swap.user2Id,
          remarks: swap.reason || null,
          createdAt: swap.createdAt,
        })
        result.set(swap.user1Id, existing)
      }
      if (ids.includes(swap.user2Id)) {
        const existing = result.get(swap.user2Id) || []
        existing.push({
          scheduleId: swap.id,
          scheduleType: SCHEDULE_SOURCE.SWAP,
          fromDate: swap.fromDate,
          toDate: swap.toDate,
          originalShiftId: swap.user2ShiftId,
          overrideShiftId: swap.user1ShiftId,
          counterpartUserId: swap.user1Id,
          remarks: swap.reason || null,
          createdAt: swap.createdAt,
        })
        result.set(swap.user2Id, existing)
      }
    }

    return result
  }

  async resolveEffectiveShifts(userIds, asOfValue, options = {}) {
    const asOf = this._normalizeAsOf(asOfValue)
    const ids = [...new Set((userIds || []).map((id) => String(id || '').trim()).filter(Boolean))]
    if (!ids.length) return []

    const assignments = await ShiftAssignment.findAll({
      where: {
        userId: { [Op.in]: ids },
        effectiveFrom: { [Op.lte]: asOf },
      },
      order: [['userId', 'ASC'], ['effectiveFrom', 'ASC'], ['createdAt', 'ASC']],
    })
    const overrides = await this._findOverridesForUsers(ids, asOf, options)

    const assignmentByUser = new Map()
    for (const row of assignments.map(plain)) {
      const existing = assignmentByUser.get(row.userId) || []
      existing.push(row)
      assignmentByUser.set(row.userId, existing)
    }

    const shiftIds = []
    for (const row of assignments.map(plain)) shiftIds.push(row.shiftId)
    for (const rows of overrides.values()) {
      for (const row of rows) shiftIds.push(row.originalShiftId, row.overrideShiftId)
    }
    const shiftMap = await this._findShifts(shiftIds)

    const results = ids.map((userId) => {
      const baseRows = assignmentByUser.get(userId) || []
      const base = pickLatestAssignment(baseRows, asOf)
      const overrideRows = overrides.get(userId) || []
      const override = pickOverride(overrideRows, asOf)
      const effectiveShiftId = override?.overrideShiftId || base?.shiftId || null
      return {
        userId,
        asOf,
        shiftId: effectiveShiftId,
        shift: shiftSummary(shiftMap.get(effectiveShiftId)),
        originalShiftId: base?.shiftId || null,
        originalShift: shiftSummary(shiftMap.get(base?.shiftId)),
        source: override
          ? override.scheduleType
          : base
            ? SCHEDULE_SOURCE.PERMANENT
            : null,
        assignmentId: base?.id || null,
        scheduleId: override?.scheduleId || null,
        scheduleType: override?.scheduleType || null,
        effectiveFrom: override ? override.fromDate : base?.effectiveFrom || null,
        effectiveTo: override?.toDate || null,
        remarks: override?.remarks || null,
        counterpartUserId: override?.counterpartUserId || null,
        isUpcoming: false,
      }
    })

    if (!options.fallbackToUpcoming) return results

    const missingIds = results.filter((row) => !row.shiftId).map((row) => row.userId)
    if (!missingIds.length) return results

    const futureAssignments = await ShiftAssignment.findAll({
      where: {
        userId: { [Op.in]: missingIds },
        effectiveFrom: { [Op.gt]: asOf },
      },
      order: [['effectiveFrom', 'ASC'], ['createdAt', 'ASC']],
    })

    const upcomingByUser = new Map()
    for (const row of futureAssignments.map(plain)) {
      const existing = upcomingByUser.get(row.userId)
      if (!existing
        || row.effectiveFrom < existing.effectiveFrom
        || (row.effectiveFrom === existing.effectiveFrom && compareCreatedAt(row, existing) >= 0)) {
        upcomingByUser.set(row.userId, row)
      }
    }
    if (!upcomingByUser.size) return results

    const upcomingShiftMap = await this._findShifts(
      [...upcomingByUser.values()].map((row) => row.shiftId)
    )

    for (const row of results) {
      if (row.shiftId) continue
      const upcoming = upcomingByUser.get(row.userId)
      if (!upcoming) continue
      const shift = shiftSummary(upcomingShiftMap.get(upcoming.shiftId))
      row.shiftId = upcoming.shiftId
      row.shift = shift
      row.originalShiftId = upcoming.shiftId
      row.originalShift = shift
      row.source = SCHEDULE_SOURCE.PERMANENT
      row.assignmentId = upcoming.id
      row.effectiveFrom = upcoming.effectiveFrom
      row.isUpcoming = true
    }

    return results
  }

  async getAssignmentOverview(asOfValue) {
    const asOf = this._normalizeAsOf(asOfValue)
    const [assignmentRows, rotations, swaps] = await Promise.all([
      ShiftAssignment.findAll({
        order: [['userId', 'ASC'], ['effectiveFrom', 'ASC'], ['createdAt', 'ASC']],
      }),
      ShiftRotation.findAll({
        where: {
          cancelledAt: null,
          toDate: { [Op.gte]: asOf },
        },
        order: [['createdAt', 'ASC']],
      }),
      ShiftSwap.findAll({
        where: {
          cancelledAt: null,
          toDate: { [Op.gte]: asOf },
        },
        order: [['createdAt', 'ASC']],
      }),
    ])

    const rotationIds = rotations.map((row) => row.id)
    const rotationEmployees = rotationIds.length
      ? await ShiftRotationEmployee.findAll({
          where: { rotationId: { [Op.in]: rotationIds } },
          order: [['createdAt', 'ASC']],
        })
      : []

    const assignmentsByUser = new Map()
    const overridesByUser = new Map()
    const shiftIds = []

    for (const row of assignmentRows.map(plain)) {
      const existing = assignmentsByUser.get(row.userId) || []
      existing.push(row)
      assignmentsByUser.set(row.userId, existing)
      shiftIds.push(row.shiftId)
    }

    const rotationMap = new Map(rotations.map((row) => [row.id, plain(row)]))
    for (const membership of rotationEmployees.map(plain)) {
      const rotation = rotationMap.get(membership.rotationId)
      if (!rotation) continue
      const existing = overridesByUser.get(membership.userId) || []
      existing.push({
        scheduleId: rotation.id,
        scheduleType: SCHEDULE_SOURCE.ROTATION,
        fromDate: rotation.fromDate,
        toDate: rotation.toDate,
        originalShiftId: rotation.fromShiftId,
        overrideShiftId: rotation.toShiftId,
        remarks: rotation.remarks || null,
        createdAt: rotation.createdAt,
      })
      overridesByUser.set(membership.userId, existing)
      shiftIds.push(rotation.fromShiftId, rotation.toShiftId)
    }

    for (const swap of swaps.map(plain)) {
      for (const [userId, originalShiftId, overrideShiftId, counterpartUserId] of [
        [swap.user1Id, swap.user1ShiftId, swap.user2ShiftId, swap.user2Id],
        [swap.user2Id, swap.user2ShiftId, swap.user1ShiftId, swap.user1Id],
      ]) {
        const existing = overridesByUser.get(userId) || []
        existing.push({
          scheduleId: swap.id,
          scheduleType: SCHEDULE_SOURCE.SWAP,
          fromDate: swap.fromDate,
          toDate: swap.toDate,
          originalShiftId,
          overrideShiftId,
          counterpartUserId,
          remarks: swap.reason || null,
          createdAt: swap.createdAt,
        })
        overridesByUser.set(userId, existing)
        shiftIds.push(originalShiftId, overrideShiftId)
      }
    }

    const shiftMap = await this._findShifts(shiftIds)
    const userIds = [...new Set([...assignmentsByUser.keys(), ...overridesByUser.keys()])]
    const current = []
    const upcoming = []

    for (const userId of userIds) {
      const baseRows = assignmentsByUser.get(userId) || []
      const overrideRows = overridesByUser.get(userId) || []
      const base = pickLatestAssignment(baseRows, asOf)
      const override = pickOverride(overrideRows, asOf)
      const effectiveShiftId = override?.overrideShiftId || base?.shiftId || null

      if (effectiveShiftId) {
        current.push({
          id: base?.id || override?.scheduleId || null,
          userId,
          shiftId: effectiveShiftId,
          effectiveFrom: override ? override.fromDate : base.effectiveFrom,
          effectiveTo: override?.toDate || null,
          createdAt: base?.createdAt || override?.createdAt || null,
          originalShiftId: base?.shiftId || null,
          originalShift: shiftSummary(shiftMap.get(base?.shiftId)),
          source: override
            ? override.scheduleType
            : SCHEDULE_SOURCE.PERMANENT,
          scheduleId: override?.scheduleId || null,
          scheduleType: override?.scheduleType || null,
          remarks: override?.remarks || null,
          counterpartUserId: override?.counterpartUserId || null,
          shift: shiftSummary(shiftMap.get(effectiveShiftId)),
        })
      }

      const candidateDates = new Set()
      for (const row of baseRows) {
        if (row.effectiveFrom > asOf) candidateDates.add(row.effectiveFrom)
      }
      for (const row of overrideRows) {
        if (row.fromDate > asOf) candidateDates.add(row.fromDate)
        const returnDate = addDays(row.toDate, 1)
        if (returnDate && returnDate > asOf) candidateDates.add(returnDate)
      }

      const sortedDates = [...candidateDates].sort()
      for (const date of sortedDates) {
        const baseAtDate = pickLatestAssignment(baseRows, date)
        const overrideAtDate = pickOverride(overrideRows, date)
        const effectiveAtDate = overrideAtDate?.overrideShiftId || baseAtDate?.shiftId || null
        if (!effectiveAtDate || effectiveAtDate === effectiveShiftId) continue
        upcoming.push({
          id: overrideAtDate?.scheduleId || baseAtDate?.id || null,
          userId,
          shiftId: effectiveAtDate,
          effectiveFrom: date,
          effectiveTo: overrideAtDate?.toDate || null,
          createdAt: overrideAtDate?.createdAt || baseAtDate?.createdAt || null,
          originalShiftId: baseAtDate?.shiftId || null,
          originalShift: shiftSummary(shiftMap.get(baseAtDate?.shiftId)),
          source: overrideAtDate
            ? overrideAtDate.scheduleType
            : SCHEDULE_SOURCE.PERMANENT,
          scheduleId: overrideAtDate?.scheduleId || null,
          scheduleType: overrideAtDate?.scheduleType || null,
          remarks: overrideAtDate?.remarks || null,
          counterpartUserId: overrideAtDate?.counterpartUserId || null,
          shift: shiftSummary(shiftMap.get(effectiveAtDate)),
        })
        break
      }
    }

    return {
      asOf,
      assignments: current,
      upcomingAssignments: upcoming,
    }
  }

  async getShiftHistory(userId, query = {}) {
    const id = String(userId || '').trim()
    if (!UUID_PATTERN.test(id)) throw new AppError(400, 'A valid user ID is required')

    const [assignments, memberships, swaps] = await Promise.all([
      ShiftAssignment.findAll({
        where: { userId: id },
        order: [['effectiveFrom', 'DESC'], ['createdAt', 'DESC']],
      }),
      ShiftRotationEmployee.findAll({
        where: { userId: id },
        order: [['createdAt', 'DESC']],
      }),
      ShiftSwap.findAll({
        where: { [Op.or]: [{ user1Id: id }, { user2Id: id }] },
        order: [['createdAt', 'DESC']],
      }),
    ])

    const rotationIds = memberships.map((row) => row.rotationId)
    const rotations = rotationIds.length
      ? await ShiftRotation.findAll({ where: { id: { [Op.in]: rotationIds } } })
      : []
    const rotationMap = new Map(rotations.map((row) => [row.id, plain(row)]))

    let usersById = new Map()
    try {
      usersById = indexUsers(await findAssignableUsers())
    } catch (error) {
      usersById = new Map()
    }

    const shiftIds = []
    for (const row of assignments.map(plain)) shiftIds.push(row.shiftId)
    for (const rotation of rotations.map(plain)) shiftIds.push(rotation.fromShiftId, rotation.toShiftId)
    for (const swap of swaps.map(plain)) shiftIds.push(swap.user1ShiftId, swap.user2ShiftId)
    const shiftMap = await this._findShifts(shiftIds)

    const entries = []
    for (const assignment of assignments.map(plain)) {
      entries.push({
        id: assignment.id,
        type: SCHEDULE_SOURCE.PERMANENT,
        status: null,
        fromDate: assignment.effectiveFrom,
        toDate: null,
        shiftId: assignment.shiftId,
        shift: shiftSummary(shiftMap.get(assignment.shiftId)),
        fromShiftId: null,
        fromShift: null,
        remarks: null,
        createdAt: assignment.createdAt,
        createdBy: assignment.createdBy,
        cancelledAt: null,
        counterpart: null,
      })
    }

    for (const membership of memberships.map(plain)) {
      const rotation = rotationMap.get(membership.rotationId)
      if (!rotation) continue
      entries.push({
        id: rotation.id,
        type: SCHEDULE_SOURCE.ROTATION,
        status: scheduleStatus(rotation),
        fromDate: rotation.fromDate,
        toDate: rotation.toDate,
        shiftId: rotation.toShiftId,
        shift: shiftSummary(shiftMap.get(rotation.toShiftId)),
        fromShiftId: rotation.fromShiftId,
        fromShift: shiftSummary(shiftMap.get(rotation.fromShiftId)),
        remarks: rotation.remarks || null,
        createdAt: rotation.createdAt,
        createdBy: rotation.createdBy,
        cancelledAt: rotation.cancelledAt,
        counterpart: null,
      })
    }

    for (const swap of swaps.map(plain)) {
      const isUser1 = swap.user1Id === id
      const counterpartId = isUser1 ? swap.user2Id : swap.user1Id
      const fromShiftId = isUser1 ? swap.user1ShiftId : swap.user2ShiftId
      const toShiftId = isUser1 ? swap.user2ShiftId : swap.user1ShiftId
      entries.push({
        id: swap.id,
        type: SCHEDULE_SOURCE.SWAP,
        status: scheduleStatus(swap),
        fromDate: swap.fromDate,
        toDate: swap.toDate,
        shiftId: toShiftId,
        shift: shiftSummary(shiftMap.get(toShiftId)),
        fromShiftId,
        fromShift: shiftSummary(shiftMap.get(fromShiftId)),
        remarks: swap.reason || null,
        createdAt: swap.createdAt,
        createdBy: swap.createdBy,
        cancelledAt: swap.cancelledAt,
        counterpart: usersById.get(counterpartId) || fallbackUser(counterpartId),
      })
    }

    entries.sort((a, b) => {
      if (a.fromDate !== b.fromDate) return a.fromDate < b.fromDate ? 1 : -1
      return compareCreatedAt(b, a)
    })

    const page = Math.max(1, parseInt(query.page, 10) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20))
    const offset = (page - 1) * limit
    return {
      data: entries.slice(offset, offset + limit),
      total: entries.length,
      page,
      limit,
    }
  }
}

const shiftScheduleResolver = new ShiftScheduleResolverService()

module.exports = {
  ShiftScheduleResolverService,
  shiftScheduleResolver,
  SCHEDULE_STATUS,
  SCHEDULE_SOURCE,
  todayDateOnly,
  addDays,
  scheduleStatus,
  shiftSummary,
}
