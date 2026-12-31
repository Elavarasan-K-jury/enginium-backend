jest.mock('@aerospace/shared-utils', () => ({
  AppError: class extends Error {
    constructor(statusCode, message) {
      super(message)
      this.statusCode = statusCode
    }
  },
}))

jest.mock('../../models', () => ({
  EmailConfig: { findOne: jest.fn() },
  NotificationPreference: { findAll: jest.fn() },
  NotificationLog: { findAndCountAll: jest.fn(), findByPk: jest.fn() },
}))

jest.mock('../../services/emailService', () => ({
  resetTransporter: jest.fn(),
  testConnection: jest.fn(),
  resendNotification: jest.fn(),
  sendLoggedDirectEmail: jest.fn(),
  renderMessageHtml: jest.fn(({ title, body, link, linkLabel }) => `<h1>${title}</h1><p>${body}</p><a href="${link}">${linkLabel || 'Open record'}</a>`),
}))

jest.mock('../../services/notification.service', () => ({
  dispatchTopic: jest.fn(),
}))

jest.mock('../../events/catalog', () => ({
  HIGH_SIGNAL_EVENTS: [],
}))

const { sendLoggedDirectEmail, renderMessageHtml } = require('../../services/emailService')
const { sendInternalEmail } = require('../notification.controller')

function mockRes() {
  return { json: jest.fn(), status: jest.fn().mockReturnThis() }
}

describe('sendInternalEmail', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('sends through SMTP and does not persist the credential body in the log', async () => {
    sendLoggedDirectEmail.mockResolvedValue({ sent: true, messageId: 'message-1', log: { id: 'log-1' } })
    const req = {
      body: {
        to: 'new@example.com',
        subject: 'Your Enginium account is ready',
        body: 'Temporary password: Secret-123',
        eventKey: 'user_invite',
        data: { userId: 'user-1' },
        link: 'https://enginium.drishtam.com/login',
        linkLabel: 'Sign in to Enginium',
      },
    }
    const res = mockRes()
    const next = jest.fn()

    await sendInternalEmail(req, res, next)

    expect(next).not.toHaveBeenCalled()
    expect(sendLoggedDirectEmail).toHaveBeenCalledWith(expect.objectContaining({
      eventKey: 'user_invite',
      source: 'internal',
      to: ['new@example.com'],
      subject: 'Your Enginium account is ready',
      body: null,
      html: expect.stringContaining('Temporary password: Secret-123'),
      data: { userId: 'user-1' },
      link: 'https://enginium.drishtam.com/login',
    }))
    expect(renderMessageHtml).toHaveBeenCalledWith(expect.objectContaining({
      link: 'https://enginium.drishtam.com/login',
      linkLabel: 'Sign in to Enginium',
    }))
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { sent: true, messageId: 'message-1', logId: 'log-1' },
    })
  })

  it('returns a 502 when SMTP delivery fails', async () => {
    sendLoggedDirectEmail.mockResolvedValue({ sent: false, error: 'No SMTP configuration found' })
    const req = { body: { to: 'user@example.com', subject: 'Subject', body: 'Body' } }
    const next = jest.fn()

    await sendInternalEmail(req, mockRes(), next)

    expect(next).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 502,
      message: 'No SMTP configuration found',
    }))
  })

  it('rejects invalid recipients', async () => {
    const req = { body: { to: 'not-an-email', subject: 'Subject', body: 'Body' } }
    const next = jest.fn()

    await sendInternalEmail(req, mockRes(), next)

    expect(sendLoggedDirectEmail).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }))
  })
})
