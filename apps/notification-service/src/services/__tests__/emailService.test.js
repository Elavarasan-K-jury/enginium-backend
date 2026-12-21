'use strict'

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }))
jest.mock('../../models', () => ({
  EmailConfig: { findOne: jest.fn() },
  NotificationLog: { create: jest.fn(), findByPk: jest.fn() },
  NotificationPreference: { findOne: jest.fn() },
}))

const nodemailer = require('nodemailer')
const { EmailConfig, NotificationLog } = require('../../models')
const {
  resetTransporter,
  sendDirectEmail,
  sendPreferenceEmail,
  sendLoggedDirectEmail,
  resendNotification,
  testConnection,
} = require('../emailService')

const config = {
  smtpHost: 'smtp.gmail.com',
  smtpPort: 587,
  smtpUser: 'jurysoftdev@gmail.com',
  smtpPass: 'euct arvc ybrk ayza',
  fromName: 'Jury HRMS',
  fromEmail: 'noreply@juryhrms.com',
  useTls: true,
}

describe('email service', () => {
  let sendMail
  let verify
  let logUpdate

  beforeEach(() => {
    jest.clearAllMocks()
    resetTransporter()
    sendMail = jest.fn().mockResolvedValue({ messageId: 'message-1' })
    verify = jest.fn().mockResolvedValue(true)
    logUpdate = jest.fn().mockResolvedValue(undefined)
    nodemailer.createTransport.mockReturnValue({ sendMail, verify })
    EmailConfig.findOne.mockResolvedValue(config)
    NotificationLog.create.mockResolvedValue({ id: 'log-1', update: logUpdate })
  })

  test('uses stored from name/email and STARTTLS on port 587', async () => {
    await sendDirectEmail({ to: ['recipient@example.com'], subject: 'Test', text: 'Hello' })

    expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'jurysoftdev@gmail.com', pass: 'euctarvcybrkayza' },
      tls: { rejectUnauthorized: true },
    }))
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: '"Jury HRMS" <noreply@juryhrms.com>',
      to: 'recipient@example.com',
      subject: 'Test',
    }))
  })

  test('sends preference email to configured recipients and logs it', async () => {
    const result = await sendPreferenceEmail({
      eventKey: 'ncr_created',
      data: { ncNumber: 'NCR-1' },
      subject: 'NCR created',
      text: 'Body',
      recipients: ['qa@example.com'],
    })

    expect(result.sent).toBe(true)
    expect(NotificationLog.create).toHaveBeenCalledWith(expect.objectContaining({
      eventKey: 'ncr_created',
      recipients: ['qa@example.com'],
      status: 'pending',
    }))
    expect(sendMail).toHaveBeenCalled()
  })

  test('logs direct emails with source, body, link, and message id', async () => {
    const result = await sendLoggedDirectEmail({
      eventKey: 'tat_reminder',
      source: 'tat',
      to: ['assignee@example.com'],
      subject: 'TAT reminder',
      text: 'Please review the record.',
      body: 'Please review the record.',
      link: '/dashboard/design-development/design-input-report',
      data: { tatEventId: 'event-1' },
    })

    expect(result.sent).toBe(true)
    expect(NotificationLog.create).toHaveBeenCalledWith(expect.objectContaining({
      eventKey: 'tat_reminder',
      source: 'tat',
      body: 'Please review the record.',
      link: '/dashboard/design-development/design-input-report',
      data: { tatEventId: 'event-1' },
      status: 'pending',
    }))
    expect(logUpdate).toHaveBeenCalledWith(expect.objectContaining({
      status: 'sent',
      messageId: 'message-1',
    }))
  })

  test('marks direct email logs as failed when SMTP fails', async () => {
    sendMail.mockRejectedValueOnce(new Error('SMTP connection refused'))

    const result = await sendLoggedDirectEmail({
      eventKey: 'test_email',
      source: 'test',
      to: ['recipient@example.com'],
      subject: 'Failure smoke',
      body: 'This should fail.',
    })

    expect(result.sent).toBe(false)
    expect(logUpdate).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed',
      error: expect.stringContaining('SMTP connection refused'),
    }))
  })

  test('resend preserves the original body, link, and data', async () => {
    NotificationLog.findByPk.mockResolvedValue({
      id: 'log-0',
      eventKey: 'test_email',
      subject: 'Test Email',
      body: 'Original body',
      link: '/dashboard/settings/notification',
      data: { source: 'smoke' },
      recipients: ['recipient@example.com'],
      ccRecipients: [],
    })

    await resendNotification('log-0')

    expect(NotificationLog.create).toHaveBeenCalledWith(expect.objectContaining({
      eventKey: 'test_email',
      source: 'resend',
      body: 'Original body',
      link: '/dashboard/settings/notification',
      data: { source: 'smoke' },
      resentFromId: 'log-0',
      recipients: ['recipient@example.com'],
    }))
  })

  test('testConnection verifies SMTP without sending mail', async () => {
    await testConnection('smtp.gmail.com', 587, 'jurysoftdev@gmail.com', 'euct arvc ybrk ayza', true)

    expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
    }))
    expect(verify).toHaveBeenCalled()
    expect(sendMail).not.toHaveBeenCalled()
  })
})
