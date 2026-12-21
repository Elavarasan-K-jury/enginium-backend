'use strict'

const mockSend = jest.fn()
const mockConnect = jest.fn()

jest.mock('kafkajs', () => ({
  Kafka: jest.fn().mockImplementation(() => ({
    producer: () => ({ connect: mockConnect, send: mockSend }),
  })),
}))

jest.mock('../notify', () => ({ notifyEvent: jest.fn().mockResolvedValue(true) }))

const { notifyEvent } = require('../notify')
const { emitEvent, disconnectProducer } = require('../kafkaProducer')

describe('kafka producer fallback', () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await disconnectProducer()
  })

  test('falls back to notification HTTP when Kafka is unavailable', async () => {
    mockConnect.mockRejectedValue(new Error('connection refused'))

    const result = await emitEvent('quality.ncr.created', { ncNumber: 'NCR-1' })

    expect(result).toBe(true)
    expect(notifyEvent).toHaveBeenCalledWith('quality.ncr.created', { ncNumber: 'NCR-1' })
  })

  test('does not call fallback when Kafka send succeeds', async () => {
    mockConnect.mockResolvedValue(undefined)
    mockSend.mockResolvedValue(undefined)

    const result = await emitEvent('quality.ncr.created', { ncNumber: 'NCR-2' })

    expect(result).toBe(true)
    expect(notifyEvent).not.toHaveBeenCalled()
  })
})
