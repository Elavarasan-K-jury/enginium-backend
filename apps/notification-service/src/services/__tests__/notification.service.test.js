'use strict'

jest.mock('../../models', () => ({
  Notification: { bulkCreate: jest.fn().mockResolvedValue([]) },
  NotificationPreference: { findOne: jest.fn() },
  NotificationSetting: { findOrCreate: jest.fn() },
  sequelize: { query: jest.fn().mockResolvedValue([{ id: 'user-1', email: 'user@example.com', roleSlug: 'qa-inspector' }]) },
  SINGLETON_ID: 'singleton',
}))

jest.mock('../emailService', () => ({
  sendPreferenceEmail: jest.fn().mockResolvedValue({ sent: true, log: { id: 'log-1' }, messageId: 'message-1' }),
  renderMessageHtml: jest.fn().mockReturnValue('<html />'),
}))

const { Notification, NotificationPreference, NotificationSetting, sequelize } = require('../../models')
const { sendPreferenceEmail } = require('../emailService')
const { dispatch } = require('../notification.service')

const preference = {
  isEnabled: true,
  recipients: [],
  ccRecipients: [],
  subjectTemplate: null,
}

describe('notification dispatcher', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    NotificationSetting.findOrCreate.mockResolvedValue([{ inAppEnabled: true }])
    NotificationPreference.findOne.mockResolvedValue(preference)
    Notification.bulkCreate.mockResolvedValue([])
  })

  test('high-signal events create in-app and email notifications', async () => {
    const result = await dispatch({
      eventKey: 'ncr_created',
      title: 'NCR created',
      data: { ncNumber: 'NCR-1' },
      target: { roles: ['qa-inspector'] },
    })

    expect(result.channels.inApp.created).toBe(1)
    expect(result.channels.email.sent).toBe(true)
    expect(sendPreferenceEmail).toHaveBeenCalledWith(expect.objectContaining({
      eventKey: 'ncr_created',
      recipients: ['user@example.com'],
    }))
  })

  test('permission targets resolve role holders and system administrators', async () => {
    await dispatch({
      eventKey: 'design_input_report_submitted',
      title: 'Design Input Report DIR-1 submitted for review',
      data: { reportNo: 'DIR-1' },
      target: { permissions: ['DESIGN_INPUT_REPORT_REVIEW'] },
    })

    expect(sequelize.query).toHaveBeenCalledWith(
      expect.stringContaining('role_permissions'),
      expect.objectContaining({
        replacements: { permissionSlugs: ['DESIGN_INPUT_REPORT_REVIEW'] },
      })
    )
    expect(sequelize.query.mock.calls[0][0]).toContain("p.slug = 'ALL_ACCESS'")
  })

  test('low-signal events only create in-app notifications', async () => {
    const result = await dispatch({
      eventKey: 'product_revision_created',
      title: 'Product revision created',
      target: { roles: ['qa-inspector'] },
    })

    expect(result.channels.inApp.created).toBe(1)
    expect(result.channels.email).toBeUndefined()
    expect(NotificationPreference.findOne).not.toHaveBeenCalled()
    expect(sendPreferenceEmail).not.toHaveBeenCalled()
  })
})
