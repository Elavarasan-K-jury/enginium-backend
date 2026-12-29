jest.mock('../../models', () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
  Shift: { findAll: jest.fn(), findByPk: jest.fn() },
  ShiftAssignment: { findAll: jest.fn() },
  ShiftRotation: { findAll: jest.fn(), findByPk: jest.fn(), create: jest.fn() },
  ShiftRotationEmployee: { findAll: jest.fn(), bulkCreate: jest.fn(), destroy: jest.fn() },
  ShiftSwap: { findAll: jest.fn(), findByPk: jest.fn(), create: jest.fn() },
}))

jest.mock('@aerospace/shared-utils', () => ({
  ...jest.requireActual('@aerospace/shared-utils'),
  callInternalApi: jest.fn(),
}))

jest.mock('../shiftScheduleAudit.service', () => ({
  recordShiftScheduleAudit: jest.fn().mockResolvedValue(undefined),
}))

jest.mock('../shiftScheduleResolver.service', () => {
  const actual = jest.requireActual('../shiftScheduleResolver.service')
  return {
    ...actual,
    shiftScheduleResolver: {
      resolveEffectiveShifts: jest.fn(),
    },
  }
})

const { callInternalApi } = require('@aerospace/shared-utils')
const {
  sequelize,
  Shift,
  ShiftRotation,
  ShiftRotationEmployee,
  ShiftSwap,
} = require('../../models')
const { shiftScheduleResolver } = require('../shiftScheduleResolver.service')
const { recordShiftScheduleAudit } = require('../shiftScheduleAudit.service')
const { shiftRotationService } = require('../shiftRotation.service')
const { shiftSwapService } = require('../shiftSwap.service')

const USER_ONE = '11111111-1111-4111-8111-111111111111'
const USER_TWO = '22222222-2222-4222-8222-222222222222'
const SHIFT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SHIFT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SHIFT_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const ROTATION_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const SWAP_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

const shiftA = { id: SHIFT_A, name: 'Morning', startDate: '2026-01-01', startTime: '06:00', endDate: '2026-12-31', endTime: '14:00', isActive: true }
const shiftB = { id: SHIFT_B, name: 'Evening', startDate: '2026-01-01', startTime: '14:00', endDate: '2026-12-31', endTime: '22:00', isActive: true }
const shiftC = { id: SHIFT_C, name: 'Night', startDate: '2026-01-01', startTime: '22:00', endDate: '2026-12-31', endTime: '06:00', isActive: true }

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

let transaction

beforeEach(() => {
  jest.clearAllMocks()
  transaction = makeTransaction()
  sequelize.transaction.mockResolvedValue(transaction)
  sequelize.query.mockResolvedValue([[], {}])
  Shift.findAll.mockResolvedValue([shiftA, shiftB, shiftC])
  ShiftRotationEmployee.findAll.mockResolvedValue([])
  ShiftRotationEmployee.bulkCreate.mockResolvedValue([])
  ShiftRotationEmployee.destroy.mockResolvedValue(1)
  ShiftSwap.findAll.mockResolvedValue([])
  callInternalApi.mockResolvedValue({
    data: [
      { id: USER_ONE, name: 'Alice', email: 'alice@example.com', employeeCode: 'EMP-1', isActive: true },
      { id: USER_TWO, name: 'Bob', email: 'bob@example.com', employeeCode: 'EMP-2', isActive: true },
    ],
  })
})

describe('shift rotation service', () => {
  const input = () => ({
    fromShiftId: SHIFT_A,
    toShiftId: SHIFT_B,
    userIds: [USER_ONE, USER_TWO],
    fromDate: dateOnly(1),
    toDate: dateOnly(2),
    remarks: 'Coverage',
  })

  test('creates a rotation for employees currently on the source shift and records an audit event', async () => {
    shiftScheduleResolver.resolveEffectiveShifts.mockResolvedValue([
      { userId: USER_ONE, shiftId: SHIFT_A },
      { userId: USER_TWO, shiftId: SHIFT_A },
    ])
    ShiftRotation.create.mockImplementation(async (values) => ({
      id: ROTATION_ID,
      ...values,
      cancelledAt: null,
      cancelledBy: null,
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
    }))

    const result = await shiftRotationService.createRotation(input(), { id: USER_TWO })

    expect(ShiftRotation.create).toHaveBeenCalledWith(expect.objectContaining({
      fromShiftId: SHIFT_A,
      toShiftId: SHIFT_B,
      createdBy: USER_TWO,
    }), { transaction })
    expect(ShiftRotationEmployee.bulkCreate).toHaveBeenCalledWith([
      { rotationId: ROTATION_ID, userId: USER_ONE },
      { rotationId: ROTATION_ID, userId: USER_TWO },
    ], { transaction })
    expect(transaction.commit).toHaveBeenCalled()
    expect(result).toMatchObject({
      id: ROTATION_ID,
      type: 'ROTATION',
      status: 'Upcoming',
      employeeCount: 2,
      fromShift: { name: 'Morning' },
      toShift: { name: 'Evening' },
    })
    expect(result.employees.map((employee) => employee.name)).toEqual(['Alice', 'Bob'])
    expect(recordShiftScheduleAudit).toHaveBeenCalledWith(
      { id: USER_TWO },
      'ROTATION_CREATED',
      expect.objectContaining({ rotationId: ROTATION_ID, userIds: [USER_ONE, USER_TWO] })
    )
  })

  test('rejects an employee who is not on the source shift and rolls back', async () => {
    shiftScheduleResolver.resolveEffectiveShifts.mockResolvedValue([
      { userId: USER_ONE, shiftId: SHIFT_A },
      { userId: USER_TWO, shiftId: SHIFT_B },
    ])

    await expect(shiftRotationService.createRotation(input(), { id: USER_TWO }))
      .rejects.toMatchObject({ statusCode: 400 })
    expect(transaction.rollback).toHaveBeenCalled()
    expect(ShiftRotation.create).not.toHaveBeenCalled()
  })

  test('rejects overlapping rotations for the same employee', async () => {
    ShiftRotationEmployee.findAll.mockResolvedValue([{ rotationId: 'conflict', userId: USER_ONE }])
    ShiftRotation.findAll.mockResolvedValue([{ id: 'conflict' }])

    await expect(shiftRotationService.createRotation(input(), { id: USER_TWO }))
      .rejects.toMatchObject({ statusCode: 409 })
    expect(transaction.rollback).toHaveBeenCalled()
    expect(ShiftRotation.create).not.toHaveBeenCalled()
  })

  test('rejects identical source and target shifts before opening a transaction', async () => {
    await expect(shiftRotationService.createRotation({ ...input(), toShiftId: SHIFT_A }, { id: USER_TWO }))
      .rejects.toMatchObject({ statusCode: 400, message: 'Source and target shifts must be different' })
    expect(sequelize.transaction).not.toHaveBeenCalled()
  })

  test('blocks editing an active rotation', async () => {
    ShiftRotation.findByPk.mockResolvedValue({
      id: ROTATION_ID,
      fromDate: dateOnly(-1),
      toDate: dateOnly(0),
      cancelledAt: null,
    })
    await expect(shiftRotationService.updateRotation(ROTATION_ID, input(), { id: USER_TWO }))
      .rejects.toMatchObject({ statusCode: 409, message: 'Only upcoming rotations can be edited' })
    expect(sequelize.transaction).not.toHaveBeenCalled()
  })

  test('expands source-shift employees on the selected date', async () => {
    shiftScheduleResolver.resolveEffectiveShifts.mockResolvedValue([
      { userId: USER_ONE, shiftId: SHIFT_A, shift: shiftA, source: 'PERMANENT' },
      { userId: USER_TWO, shiftId: SHIFT_B, shift: shiftB, source: 'PERMANENT' },
    ])
    const result = await shiftRotationService.findRotationEmployees({
      fromShiftId: SHIFT_A,
      asOf: dateOnly(1),
    })
    expect(result.total).toBe(1)
    expect(result.data[0]).toMatchObject({ id: USER_ONE, name: 'Alice', currentShift: { name: 'Morning' } })
  })

  test('includes employees with upcoming source-shift assignments in groups and employee options', async () => {
    shiftScheduleResolver.resolveEffectiveShifts.mockResolvedValue([
      {
        userId: USER_ONE,
        shiftId: SHIFT_A,
        shift: shiftA,
        source: 'PERMANENT',
        effectiveFrom: dateOnly(1),
        isUpcoming: true,
      },
      { userId: USER_TWO, shiftId: null, shift: null, source: null, isUpcoming: false },
    ])

    const groups = await shiftRotationService.findRotationGroups(dateOnly(0))
    expect(groups.groups).toEqual([expect.objectContaining({ shiftId: SHIFT_A, count: 1 })])
    expect(groups.unassignedCount).toBe(1)
    expect(shiftScheduleResolver.resolveEffectiveShifts).toHaveBeenCalledWith(
      [USER_ONE, USER_TWO],
      dateOnly(0),
      { fallbackToUpcoming: true }
    )

    const result = await shiftRotationService.findRotationEmployees({
      fromShiftId: SHIFT_A,
      asOf: dateOnly(0),
    })
    expect(result.total).toBe(1)
    expect(result.data[0]).toMatchObject({
      id: USER_ONE,
      currentShift: { name: 'Morning' },
      effectiveFrom: dateOnly(1),
      isUpcoming: true,
    })
  })
})

describe('shift swap service', () => {
  const input = () => ({
    user1Id: USER_ONE,
    user2Id: USER_TWO,
    fromDate: dateOnly(1),
    toDate: dateOnly(2),
    reason: 'Coverage',
  })

  test('creates a swap between employees on different shifts and records an audit event', async () => {
    shiftScheduleResolver.resolveEffectiveShifts.mockResolvedValue([
      { userId: USER_ONE, shiftId: SHIFT_A, shift: shiftA },
      { userId: USER_TWO, shiftId: SHIFT_C, shift: shiftC },
    ])
    ShiftSwap.create.mockImplementation(async (values) => ({
      id: SWAP_ID,
      ...values,
      cancelledAt: null,
      cancelledBy: null,
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
    }))

    const result = await shiftSwapService.createSwap(input(), { id: USER_ONE })

    expect(ShiftSwap.create).toHaveBeenCalledWith(expect.objectContaining({
      user1Id: USER_ONE,
      user2Id: USER_TWO,
      user1ShiftId: SHIFT_A,
      user2ShiftId: SHIFT_C,
      createdBy: USER_ONE,
    }), { transaction })
    expect(result).toMatchObject({
      id: SWAP_ID,
      type: 'SWAP',
      status: 'Upcoming',
      user1: { name: 'Alice' },
      user2: { name: 'Bob' },
      user1Shift: { name: 'Morning' },
      user2Shift: { name: 'Night' },
    })
    expect(recordShiftScheduleAudit).toHaveBeenCalledWith(
      { id: USER_ONE },
      'SWAP_CREATED',
      expect.objectContaining({ swapId: SWAP_ID })
    )
  })

  test('rejects swapping an employee with themselves before opening a transaction', async () => {
    await expect(shiftSwapService.createSwap({ ...input(), user2Id: USER_ONE }, { id: USER_ONE }))
      .rejects.toMatchObject({ statusCode: 400, message: 'Employees must be different to swap shifts' })
    expect(sequelize.transaction).not.toHaveBeenCalled()
  })

  test('rejects a swap when both employees are on the same shift and rolls back', async () => {
    shiftScheduleResolver.resolveEffectiveShifts.mockResolvedValue([
      { userId: USER_ONE, shiftId: SHIFT_A, shift: shiftA },
      { userId: USER_TWO, shiftId: SHIFT_A, shift: shiftA },
    ])
    await expect(shiftSwapService.createSwap(input(), { id: USER_ONE }))
      .rejects.toMatchObject({ statusCode: 400, message: 'Employees must be assigned to different shifts to swap' })
    expect(transaction.rollback).toHaveBeenCalled()
    expect(ShiftSwap.create).not.toHaveBeenCalled()
  })

  test('rejects overlapping swaps for the same employee', async () => {
    ShiftSwap.findAll.mockResolvedValue([{ id: 'conflict', user1Id: USER_ONE, user2Id: USER_TWO }])
    await expect(shiftSwapService.createSwap(input(), { id: USER_ONE }))
      .rejects.toMatchObject({ statusCode: 409 })
    expect(transaction.rollback).toHaveBeenCalled()
    expect(ShiftSwap.create).not.toHaveBeenCalled()
  })

  test('blocks editing an active swap', async () => {
    ShiftSwap.findByPk.mockResolvedValue({
      id: SWAP_ID,
      fromDate: dateOnly(-1),
      toDate: dateOnly(0),
      cancelledAt: null,
    })
    await expect(shiftSwapService.updateSwap(SWAP_ID, input(), { id: USER_ONE }))
      .rejects.toMatchObject({ statusCode: 409, message: 'Only upcoming swaps can be edited' })
    expect(sequelize.transaction).not.toHaveBeenCalled()
  })

  test('lists swap employee options with effective shift details', async () => {
    shiftScheduleResolver.resolveEffectiveShifts.mockResolvedValue([
      { userId: USER_ONE, shiftId: SHIFT_A, shift: shiftA, source: 'PERMANENT' },
      { userId: USER_TWO, shiftId: SHIFT_C, shift: shiftC, source: 'PERMANENT' },
    ])
    const rows = await shiftSwapService.findSwapEmployeeOptions({ asOf: dateOnly(1) })
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ id: USER_ONE, currentShift: { name: 'Morning' }, effectiveShiftId: SHIFT_A })
  })
})
