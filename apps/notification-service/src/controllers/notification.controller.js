'use strict'

const { Op } = require('sequelize')
const { EmailConfig, NotificationPreference, NotificationLog } = require('../models')
const { AppError } = require('@aerospace/shared-utils')
const {
  resetTransporter,
  testConnection,
  resendNotification,
  sendLoggedDirectEmail,
  renderMessageHtml,
} = require('../services/emailService')
const { dispatchTopic } = require('../services/notification.service')
const { HIGH_SIGNAL_EVENTS } = require('../events/catalog')

const HIGH_SIGNAL_KEYS = HIGH_SIGNAL_EVENTS.map((event) => event.eventKey)
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normalizeEmails(input) {
  const values = (Array.isArray(input) ? input : [input])
    .map((email) => String(email || '').trim())
    .filter(Boolean)
  const invalid = values.filter((email) => !EMAIL_PATTERN.test(email))
  if (invalid.length) throw new AppError(400, `Invalid email address: ${invalid[0]}`)
  return [...new Set(values)]
}

async function activeSmtpConfig() {
  return EmailConfig.findOne({ where: { isActive: true }, order: [['createdAt', 'DESC']] })
}

exports.getSmtpConfig = async (req, res, next) => {
  try {
    const config = await EmailConfig.findOne({
      where: { isActive: true },
      order: [['createdAt', 'DESC']],
      attributes: { exclude: ['smtpPass'] },
    })
    res.json({ success: true, data: config ? { ...config.toJSON(), hasPassword: true } : null })
  } catch (err) { next(err) }
}

exports.saveSmtpConfig = async (req, res, next) => {
  try {
    const { smtpHost, smtpPort, smtpUser, smtpPass, fromName, fromEmail, useTls } = req.body
    const port = Number.parseInt(smtpPort, 10)
    if (!smtpHost || !port || !smtpUser || !fromEmail) {
      throw new AppError(400, 'SMTP host, port, username and from email are required')
    }
    if (!EMAIL_PATTERN.test(String(fromEmail).trim())) {
      throw new AppError(400, 'A valid from email is required')
    }

    const existing = await activeSmtpConfig()
    const password = String(smtpPass || existing?.smtpPass || '')
    if (!password) throw new AppError(400, 'SMTP password is required')

    const config = await EmailConfig.sequelize.transaction(async (transaction) => {
      await EmailConfig.update({ isActive: false }, { where: {}, transaction })
      return EmailConfig.create({
        smtpHost: String(smtpHost).trim(),
        smtpPort: port,
        smtpUser: String(smtpUser).trim(),
        smtpPass: password,
        fromName: String(fromName || 'ERP').trim() || 'ERP',
        fromEmail: String(fromEmail).trim(),
        useTls: useTls !== false,
        isActive: true,
      }, { transaction })
    })

    resetTransporter()
    res.json({
      success: true,
      data: {
        id: config.id,
        smtpHost: config.smtpHost,
        smtpPort: config.smtpPort,
        smtpUser: config.smtpUser,
        fromName: config.fromName,
        fromEmail: config.fromEmail,
        useTls: config.useTls,
        isActive: config.isActive,
        hasPassword: true,
      },
    })
  } catch (err) { next(err) }
}

exports.testSmtp = async (req, res, next) => {
  try {
    const { smtpHost, smtpPort, smtpUser, smtpPass, useTls } = req.body
    const existing = await activeSmtpConfig()
    const host = smtpHost || existing?.smtpHost
    const port = Number.parseInt(smtpPort || existing?.smtpPort, 10)
    const user = smtpUser || existing?.smtpUser
    const password = smtpPass || existing?.smtpPass
    const secure = useTls === undefined ? existing?.useTls !== false : useTls !== false
    if (!host || !port || !user || !password) {
      throw new AppError(400, 'SMTP host, port, username and password are required')
    }
    await testConnection(host, port, user, password, secure)
    res.json({ success: true, message: 'SMTP connection successful' })
  } catch (err) {
    if (err.statusCode) return next(err)
    next(new AppError(400, `SMTP test failed: ${err.message}`))
  }
}

exports.getPreferences = async (req, res, next) => {
  try {
    const prefs = await NotificationPreference.findAll({
      where: { eventKey: { [Op.in]: HIGH_SIGNAL_KEYS } },
      order: [['category', 'ASC'], ['label', 'ASC']],
    })
    res.json({ success: true, data: prefs })
  } catch (err) { next(err) }
}

exports.updatePreference = async (req, res, next) => {
  try {
    const { eventKey } = req.params
    const pref = await NotificationPreference.findOne({ where: { eventKey } })
    if (!pref) throw new AppError(404, 'Notification preference not found')
    const { isEnabled, recipients, ccRecipients, subjectTemplate } = req.body
    const patch = {}
    if (typeof isEnabled === 'boolean') patch.isEnabled = isEnabled
    if (recipients !== undefined) patch.recipients = normalizeEmails(recipients)
    if (ccRecipients !== undefined) patch.ccRecipients = normalizeEmails(ccRecipients)
    if (subjectTemplate !== undefined) patch.subjectTemplate = subjectTemplate ? String(subjectTemplate).trim() : null
    await pref.update(patch)
    res.json({ success: true, data: pref })
  } catch (err) { next(err) }
}

exports.getLogs = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1)
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50))
    const where = {}
    if (req.query.eventKey) where.eventKey = req.query.eventKey
    if (req.query.status) where.status = req.query.status
    if (req.query.source) where.source = req.query.source
    const { rows, count } = await NotificationLog.findAndCountAll({
      where,
      offset: (page - 1) * limit,
      limit,
      order: [['createdAt', 'DESC']],
    })
    res.json({ success: true, data: rows, total: count, page, limit })
  } catch (err) { next(err) }
}

exports.resendEmail = async (req, res, next) => {
  try {
    const log = await resendNotification(req.params.id)
    res.json({ success: true, data: log })
  } catch (err) {
    next(new AppError(400, err.message))
  }
}

exports.sendTestEmail = async (req, res, next) => {
  try {
    const { to, subject, body } = req.body
    const recipients = normalizeEmails(to)
    if (!recipients.length) throw new AppError(400, 'Recipient email required')
    const finalSubject = String(subject || 'Test Email from ERP').trim()
    const finalBody = String(body || 'This is a test email from ERP.')
    const result = await sendLoggedDirectEmail({
      eventKey: 'test_email',
      source: 'test',
      to: recipients,
      subject: finalSubject,
      html: renderMessageHtml({ title: finalSubject, body: finalBody }),
      text: finalBody,
      body: finalBody,
    })
    if (!result.sent) throw new Error(result.error || 'Email send failed')
    res.json({ success: true, data: { messageId: result.messageId, to: recipients, logId: result.log?.id }, message: 'Test email sent' })
  } catch (err) {
    next(new AppError(400, err.message))
  }
}

exports.sendInternalEmail = async (req, res, next) => {
  try {
    const { to, subject, body, eventKey, data, link, linkLabel } = req.body || {}
    const recipients = normalizeEmails(to)
    if (!recipients.length) throw new AppError(400, 'Recipient email required')
    const finalSubject = String(subject || '').trim()
    const finalBody = String(body || '').trim()
    if (!finalSubject) throw new AppError(400, 'Email subject is required')
    if (!finalBody) throw new AppError(400, 'Email body is required')

    const result = await sendLoggedDirectEmail({
      eventKey: String(eventKey || 'internal_email').trim() || 'internal_email',
      source: 'internal',
      to: recipients,
      subject: finalSubject,
      html: renderMessageHtml({ title: finalSubject, body: finalBody, link, linkLabel }),
      body: null,
      data: data && typeof data === 'object' ? data : {},
      link: link || null,
    })
    if (!result.sent) throw new AppError(502, result.error || 'Email send failed')
    res.json({ success: true, data: { sent: true, messageId: result.messageId, logId: result.log?.id } })
  } catch (err) { next(err) }
}

exports.dispatchInternalEvent = async (req, res, next) => {
  try {
    const { topic, event } = req.body || {}
    if (!topic) throw new AppError(400, 'topic is required')
    const result = await dispatchTopic(topic, event || {})
    res.json({ success: true, data: result })
  } catch (err) { next(err) }
}
