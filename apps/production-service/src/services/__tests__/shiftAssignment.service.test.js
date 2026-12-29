jest.mock('../../models', () => {
  const sequelize = { transaction: jest.fn() }
  return {
    sequelize,
    Shift: { findByPk: jest.fn(), findAll: jest.fn() },
    ShiftAssignment: { destroy: jest.fn(), bulkCreate: jest.fn(), findAll: jest.fn() },
    ShiftRotation: { findAll: jest.fn() },
    ShiftRotationEmployee: { findAll: jest.fn() },
    ShiftSwap: { findAll: jest.fn() },
  }
})

jest.mock('@aerospace/shared-utils', () => ({
  ...jest.requireActual('@aerospace/shared-utils'),
  callInternalApi: jest.fn(),
}))

const { Op } = require('sequelize')
const { callInternalApi } = require('@aerospace/shared-utils')
const { Shift, ShiftAssignment, ShiftRotation, ShiftRotationEmployee, ShiftSwap, sequelize } = require('../../models')
const {
  ShiftAssignmentService,
  todayDateOnly,
  validateEffectiveFrom,
} = require('../shiftAssignment.service')

const USER_ONE = '11111111-1111-4111-8111-111111111111'
const USER_TWO = '22222222-2222-4222-8222-222222222222'
const USER_THREE = '33333333-3333-4333-8333-333333333333'
const SHIFT_ID = '44444444-4444-4444-8444-444444444444'

function dateOnly(offsetDays) {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function makeTransaction() {
  return {
    commit: jest.fn().mockResolvedValue(undefined),
    rollback: jest.fn().mockResolvedValue(undefined),
  }
}

const activeShift = { id: SHIFT_ID, name: 'Shift A', isActive: true }

describe('shift assignment effective date helpers', () => {
  test('accepts today and future dates and rejects past or invalid dates', () => {
    expect(validateEffectiveFrom(todayDateOnly())).toBe(todayDateOnly())
    expect(validateEffectiveFrom(dateOnly(1))).toBe(dateOnly(1))
    expect(() => validateEffectiveFrom(dateOnly(-1))).toThrow('Effective date cannot be in the past')
    expect(() => validateEffectiveFrom('2026-02-30')).toThrow('Effective date must be a valid date')
    expect(() => validateEffectiveFrom('')).toThrow('Effective date must be a valid date')
  })
})

describe('shift assignment service', () => {
  const service = new ShiftAssignmentService()
  let transaction

  beforeEach(() => {
    jest.clearAllMocks()
    transaction = makeTransaction()
    sequelize.transaction.mockResolvedValue(transaction)
    ShiftAssignment.destroy.mockResolvedValue(1)
    ShiftAssignment.bulkCreate.mockResolvedValue([])
    Shift.findByPk.mockResolvedValue(activeShift)
    ShiftRotation.findAll.mockResolvedValue([])
    ShiftRotationEmployee.findAll.mockResolvedValue([])
    ShiftSwap.findAll.mockResolvedValue([])
    callInternalApi.mockResolvedValue({
      data: [
        { id: USER_ONE, isActive: true },
        { id: USER_TWO, isActive: true },
      ],
    })
  })

  test('replaces assignments from the effective date onward for selected active users', async () => {
    const effectiveFrom = dateOnly(2)
    const result = await service.assignShift({
      userIds: [USER_ONE, USER_TWO],
      shiftId: SHIFT_ID,
      effectiveFrom,
    }, USER_THREE)

    expect(ShiftAssignment.destroy).toHaveBeenCalledWith({
      where: {
        userId: { [Op.in]: [USER_ONE, USER_TWO] },
        effectiveFrom: { [Op.gte]: effectiveFrom },
      },
      transaction,
    })
    expect(ShiftAssignment.bulkCreate).toHaveBeenCalledWith([
      { userId: USER_ONE, shiftId: SHIFT_ID, effectiveFrom, createdBy: USER_THREE },
      { userId: USER_TWO, shiftId: SHIFT_ID, effectiveFrom, createdBy: USER_THREE },
    ], { transaction })
    expect(transaction.commit).toHaveBeenCalled()
    expect(result).toMatchObject({
      count: 2,
      userIds: [USER_ONE, USER_TWO],
      shiftId: SHIFT_ID,
      effectiveFrom,
    })
  })

  test('allows today as the effective date, deduplicates users and defaults creator to null', async () => {
    const effectiveFrom = todayDateOnly()
    const result = await service.assignShift({
      userIds: [USER_ONE, USER_ONE],
      shiftId: SHIFT_ID,
      effectiveFrom,
    })

    expect(ShiftAssignment.bulkCreate).toHaveBeenCalledWith([
      { userId: USER_ONE, shiftId: SHIFT_ID, effectiveFrom, createdBy: null },
    ], { transaction })
    expect(result.count).toBe(1)
  })

  test('rejects past effective dates before loading a shift or users', async () => {
    await expect(service.assignShift({
      userIds: [USER_ONE],
      shiftId: SHIFT_ID,
      effectiveFrom: dateOnly(-1),
    })).rejects.toMatchObject({ statusCode: 400, message: 'Effective date cannot be in the past' })

    expect(Shift.findByPk).not.toHaveBeenCalled()
    expect(callInternalApi).not.toHaveBeenCalled()
    expect(sequelize.transaction).not.toHaveBeenCalled()
  })

  test('rejects empty, duplicate-only blank and invalid user selections', async () => {
    await expect(service.assignShift({
      userIds: [], shiftId: SHIFT_ID, effectiveFrom: todayDateOnly(),
    })).rejects.toMatchObject({ statusCode: 400, message: 'At least one user must be selected' })
    await expect(service.assignShift({
      userIds: ['not-a-uuid'], shiftId: SHIFT_ID, effectiveFrom: todayDateOnly(),
    })).rejects.toMatchObject({ statusCode: 400, message: 'Selected users contain an invalid user ID' })
  })

  test('rejects missing and inactive shifts', async () => {
    Shift.findByPk.mockResolvedValueOnce(null)
    await expect(service.assignShift({
      userIds: [USER_ONE], shiftId: SHIFT_ID, effectiveFrom: todayDateOnly(),
    })).rejects.toMatchObject({ statusCode: 404 })

    Shift.findByPk.mockResolvedValueOnce({ id: SHIFT_ID, name: 'Old', isActive: false })
    await expect(service.assignShift({
      userIds: [USER_ONE], shiftId: SHIFT_ID, effectiveFrom: todayDateOnly(),
    })).rejects.toMatchObject({ statusCode: 400, message: 'Inactive shifts cannot be assigned' })
    expect(sequelize.transaction).not.toHaveBeenCalled()
  })

  test('rejects users who are inactive or not returned by the assignable-user endpoint', async () => {
    await expect(service.assignShift({
      userIds: [USER_ONE, USER_THREE],
      shiftId: SHIFT_ID,
      effectiveFrom: todayDateOnly(),
    })).rejects.toMatchObject({ statusCode: 400, message: 'Selected users must be active and assignable' })
    expect(sequelize.transaction).not.toHaveBeenCalled()
  })

  test('returns 503 when auth-service cannot validate users', async () => {
    callInternalApi.mockRejectedValueOnce(new Error('connection refused'))
    await expect(service.assignShift({
      userIds: [USER_ONE], shiftId: SHIFT_ID, effectiveFrom: todayDateOnly(),
    })).rejects.toMatchObject({ statusCode: 503, message: 'Unable to load users from auth service' })
  })

  test('rolls back and maps unique conflicts to 409', async () => {
    const error = new Error('duplicate')
    error.name = 'SequelizeUniqueConstraintError'
    ShiftAssignment.bulkCreate.mockRejectedValueOnce(error)

    await expect(service.assignShift({
      userIds: [USER_ONE], shiftId: SHIFT_ID, effectiveFrom: todayDateOnly(),
    })).rejects.toMatchObject({ statusCode: 409 })
    expect(transaction.rollback).toHaveBeenCalled()
    expect(transaction.commit).not.toHaveBeenCalled()
  })

  test('lists effective assignments with original shift and schedule source metadata', async () => {
    ShiftAssignment.findAll.mockResolvedValue([
      { id: 'a2', userId: USER_ONE, shiftId: SHIFT_ID, effectiveFrom: '2026-12-20', createdAt: '2026-12-01T00:00:00.000Z' },
      { id: 'a1', userId: USER_ONE, shiftId: 'old-shift', effectiveFrom: '2026-12-01', createdAt: '2026-11-20T00:00:00.000Z' },
      { id: 'b1', userId: USER_TWO, shiftId: 'missing-shift', effectiveFrom: '2026-12-10', createdAt: '2026-12-01T00:00:00.000Z' },
    ])
    Shift.findAll.mockResolvedValue([{
      id: SHIFT_ID,
      name: 'Shift A',
      startDate: '2026-12-01',
      startTime: '08:00',
      endDate: '2026-12-01',
      endTime: '16:00',
      isActive: true,
    }])

    const result = await service.findCurrentAssignments({ asOf: '2026-12-26' })

    expect(ShiftAssignment.findAll).toHaveBeenCalledTimes(1)
    expect(result.asOf).toBe('2026-12-26')
    expect(result.assignments).toHaveLength(2)
    expect(result.assignments[0]).toMatchObject({
      id: 'a2',
      userId: USER_ONE,
      effectiveFrom: '2026-12-20',
      source: 'PERMANENT',
      originalShiftId: SHIFT_ID,
      shift: { id: SHIFT_ID, name: 'Shift A', startTime: '08:00', endTime: '16:00' },
    })
    expect(result.assignments[1].shift).toBeNull()
    expect(result.upcomingAssignments).toEqual([])
  })

  test('returns the earliest upcoming assignment for each user with shift details', async () => {
    const futureShiftId = '55555555-5555-4555-8555-555555555555'
    ShiftAssignment.findAll.mockResolvedValue([
      { id: 'u1', userId: USER_ONE, shiftId: SHIFT_ID, effectiveFrom: '2026-12-29', createdAt: '2026-12-28T00:00:00.000Z' },
      { id: 'u2', userId: USER_ONE, shiftId: futureShiftId, effectiveFrom: '2027-01-05', createdAt: '2026-12-28T00:00:00.000Z' },
      { id: 'u3', userId: USER_TWO, shiftId: futureShiftId, effectiveFrom: '2026-12-30', createdAt: '2026-12-28T00:00:00.000Z' },
    ])
    Shift.findAll.mockResolvedValue([
      { id: SHIFT_ID, name: 'Shift A', isActive: true },
      { id: futureShiftId, name: 'Shift B', isActive: true },
    ])

    const result = await service.findCurrentAssignments({ asOf: '2026-12-28' })

    expect(result.upcomingAssignments).toHaveLength(2)
    expect(result.upcomingAssignments[0]).toMatchObject({
      id: 'u1',
      userId: USER_ONE,
      effectiveFrom: '2026-12-29',
      shift: { id: SHIFT_ID, name: 'Shift A' },
    })
    expect(result.upcomingAssignments[1]).toMatchObject({
      id: 'u3',
      userId: USER_TWO,
      effectiveFrom: '2026-12-30',
      shift: { id: futureShiftId, name: 'Shift B' },
    })
  })

  test('defaults current assignments to today and rejects invalid asOf dates', async () => {
    ShiftAssignment.findAll.mockResolvedValue([])
    const result = await service.findCurrentAssignments()
    expect(result.asOf).toBe(todayDateOnly())
    expect(Shift.findAll).not.toHaveBeenCalled()

    await expect(service.findCurrentAssignments({ asOf: '2026-02-30' }))
      .rejects.toMatchObject({ statusCode: 400, message: 'asOf must be a valid date in YYYY-MM-DD format' })
  })

  test('lists only active users from the auth-service assignable endpoint', async () => {
    callInternalApi.mockResolvedValueOnce({
      data: [{ id: USER_ONE, isActive: true }, { id: USER_TWO, isActive: false }],
    })
    const result = await service.findAssignableUsers()
    expect(result).toEqual([{ id: USER_ONE, isActive: true }])
    expect(callInternalApi).toHaveBeenCalledWith('http://localhost:4001/internal/users/assignable')
  })
})
