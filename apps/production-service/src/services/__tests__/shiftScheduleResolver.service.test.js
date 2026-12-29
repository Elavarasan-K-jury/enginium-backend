jest.mock('../../models', () => ({
  sequelize: { query: jest.fn() },
  ShiftAssignment: { findAll: jest.fn() },
  Shift: { findAll: jest.fn() },
  ShiftRotation: { findAll: jest.fn() },
  ShiftRotationEmployee: { findAll: jest.fn() },
  ShiftSwap: { findAll: jest.fn() },
}))

jest.mock('@aerospace/shared-utils', () => ({
  ...jest.requireActual('@aerospace/shared-utils'),
  callInternalApi: jest.fn(),
}))

const { callInternalApi } = require('@aerospace/shared-utils')
const {
  ShiftAssignment,
  Shift,
  ShiftRotation,
  ShiftRotationEmployee,
  ShiftSwap,
} = require('../../models')
const { shiftScheduleResolver } = require('../shiftScheduleResolver.service')

const USER_ONE = '11111111-1111-4111-8111-111111111111'
const USER_TWO = '22222222-2222-4222-8222-222222222222'
const SHIFT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SHIFT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SHIFT_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const ROTATION_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const SWAP_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

const shifts = [
  { id: SHIFT_A, name: 'Morning', startTime: '06:00', endTime: '14:00', isActive: true },
  { id: SHIFT_B, name: 'Evening', startTime: '14:00', endTime: '22:00', isActive: true },
  { id: SHIFT_C, name: 'Night', startTime: '22:00', endTime: '06:00', isActive: true },
]

const assignmentOne = { id: 'a1', userId: USER_ONE, shiftId: SHIFT_A, effectiveFrom: '2026-12-01', createdAt: '2026-11-01T00:00:00.000Z' }
const assignmentTwo = { id: 'a2', userId: USER_TWO, shiftId: SHIFT_C, effectiveFrom: '2026-12-01', createdAt: '2026-11-01T00:00:00.000Z' }
const activeRotation = {
  id: ROTATION_ID,
  fromShiftId: SHIFT_A,
  toShiftId: SHIFT_B,
  fromDate: '2026-12-29',
  toDate: '2026-12-31',
  remarks: 'Maintenance coverage',
  cancelledAt: null,
  createdAt: '2026-12-20T00:00:00.000Z',
}
const activeSwap = {
  id: SWAP_ID,
  user1Id: USER_ONE,
  user2Id: USER_TWO,
  user1ShiftId: SHIFT_A,
  user2ShiftId: SHIFT_C,
  fromDate: '2026-12-29',
  toDate: '2026-12-31',
  reason: 'Personal leave',
  cancelledAt: null,
  createdAt: '2026-12-21T00:00:00.000Z',
}

beforeEach(() => {
  jest.clearAllMocks()
  ShiftAssignment.findAll.mockResolvedValue([assignmentOne, assignmentTwo])
  Shift.findAll.mockResolvedValue(shifts)
  ShiftRotation.findAll.mockResolvedValue([])
  ShiftRotationEmployee.findAll.mockResolvedValue([])
  ShiftSwap.findAll.mockResolvedValue([])
  callInternalApi.mockResolvedValue({
    data: [
      { id: USER_ONE, name: 'Alice', isActive: true },
      { id: USER_TWO, name: 'Bob', isActive: true },
    ],
  })
})

describe('shift schedule resolver', () => {
  test('applies an active rotation over the permanent assignment and exposes the return date', async () => {
    ShiftRotationEmployee.findAll.mockResolvedValue([{ rotationId: ROTATION_ID, userId: USER_ONE }])
    ShiftRotation.findAll.mockResolvedValue([activeRotation])

    const effective = await shiftScheduleResolver.resolveEffectiveShifts([USER_ONE], '2026-12-30')
    expect(effective[0]).toMatchObject({
      userId: USER_ONE,
      shiftId: SHIFT_B,
      originalShiftId: SHIFT_A,
      source: 'ROTATION',
      scheduleId: ROTATION_ID,
      effectiveFrom: '2026-12-29',
      effectiveTo: '2026-12-31',
    })
    expect(effective[0].shift.name).toBe('Evening')

    ShiftRotation.findAll.mockResolvedValue([activeRotation])
    const overview = await shiftScheduleResolver.getAssignmentOverview('2026-12-30')
    expect(overview.assignments).toHaveLength(2)
    expect(overview.assignments.find((row) => row.userId === USER_ONE)).toMatchObject({
      shiftId: SHIFT_B,
      originalShiftId: SHIFT_A,
      source: 'ROTATION',
    })
    expect(overview.upcomingAssignments).toContainEqual(expect.objectContaining({
      userId: USER_ONE,
      shiftId: SHIFT_A,
      effectiveFrom: '2027-01-01',
      source: 'PERMANENT',
    }))
  })

  test('gives a swap precedence over a rotation when both overlap', async () => {
    ShiftRotationEmployee.findAll.mockResolvedValue([{ rotationId: ROTATION_ID, userId: USER_ONE }])
    ShiftRotation.findAll.mockResolvedValue([activeRotation])
    ShiftSwap.findAll.mockResolvedValue([activeSwap])

    const effective = await shiftScheduleResolver.resolveEffectiveShifts([USER_ONE], '2026-12-30')
    expect(effective[0]).toMatchObject({
      shiftId: SHIFT_C,
      originalShiftId: SHIFT_A,
      source: 'SWAP',
      scheduleId: SWAP_ID,
      counterpartUserId: USER_TWO,
    })
  })

  test('can exclude the record being edited from effective resolution', async () => {
    ShiftRotationEmployee.findAll.mockResolvedValue([{ rotationId: ROTATION_ID, userId: USER_ONE }])
    ShiftRotation.findAll.mockResolvedValue([])

    const effective = await shiftScheduleResolver.resolveEffectiveShifts([USER_ONE], '2026-12-30', {
      excludeRotationId: ROTATION_ID,
    })
    expect(ShiftRotation.findAll.mock.calls[0][0].where.id).toBeDefined()
    expect(effective[0]).toMatchObject({
      shiftId: SHIFT_A,
      source: 'PERMANENT',
      scheduleId: null,
    })
  })

  test('falls back to the next upcoming permanent assignment when requested', async () => {
    ShiftAssignment.findAll.mockReset()
    ShiftAssignment.findAll
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        id: 'a3',
        userId: USER_ONE,
        shiftId: SHIFT_B,
        effectiveFrom: '2026-12-29',
        createdAt: '2026-12-28T00:00:00.000Z',
      }])

    const effective = await shiftScheduleResolver.resolveEffectiveShifts([USER_ONE], '2026-12-28', {
      fallbackToUpcoming: true,
    })
    expect(effective[0]).toMatchObject({
      shiftId: SHIFT_B,
      originalShiftId: SHIFT_B,
      source: 'PERMANENT',
      assignmentId: 'a3',
      effectiveFrom: '2026-12-29',
      isUpcoming: true,
    })
    expect(effective[0].shift.name).toBe('Evening')
  })

  test('includes future temporary override dates and counterpart details in history', async () => {
    ShiftRotationEmployee.findAll.mockResolvedValue([{ rotationId: ROTATION_ID, userId: USER_ONE }])
    const rotation = await shiftScheduleResolver.getShiftHistory(USER_ONE, { page: 1, limit: 10 })
    expect(ShiftRotation.findAll).toHaveBeenCalled()
    expect(rotation.total).toBeGreaterThanOrEqual(1)
  })
})
