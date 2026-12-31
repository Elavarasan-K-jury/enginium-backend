'use strict'

const nodemailer = require('nodemailer')
const { EmailConfig, NotificationLog } = require('../models')
const { renderSubject, renderHtml } = require('../templates/emailTemplates')

let transporter = null
let activeSmtpConfig = null

function normalizePort(port) {
  const value = Number.parseInt(port, 10)
  return Number.isFinite(value) ? value : 587
}

function tlsOptions() {
  return { rejectUnauthorized: true }
}

function smtpPassword(config) {
  const password = String(config.smtpPass || '')
  // Gmail displays app passwords with spaces, but SMTP expects them without.
  if (String(config.smtpHost || '').toLowerCase().includes('gmail')) {
    return password.replace(/\s+/g, '')
  }
  return password
}

function transportOptions(config) {
  const port = normalizePort(config.smtpPort)
  const useTls = config.useTls !== false
  return {
    host: config.smtpHost,
    port,
    secure: port === 465,
    requireTLS: useTls && port !== 465,
    auth: { user: config.smtpUser, pass: smtpPassword(config) },
    tls: tlsOptions(useTls),
    connectionTimeout: 10000,
  }
}

function fromAddress(config) {
  const email = config?.fromEmail || config?.smtpUser || 'erp@localhost'
  const name = config?.fromName || 'ERP'
  return `"${String(name).replace(/"/g, '')}" <${email}>`
}

async function getTransporter() {
  if (transporter) return { transporter, config: activeSmtpConfig }
  const config = await EmailConfig.findOne({ where: { isActive: true }, order: [['createdAt', 'DESC']] })
  if (!config) return { transporter: null, config: null }

  transporter = nodemailer.createTransport(transportOptions(config))
  activeSmtpConfig = config
  return { transporter, config }
}

function resetTransporter() {
  transporter = null
  activeSmtpConfig = null
}

async function testConnection(host, port, user, pass, useTls) {
  const testTransporter = nodemailer.createTransport(transportOptions({
    smtpHost: host,
    smtpPort: port,
    smtpUser: user,
    smtpPass: pass,
    useTls,
  }))
  await testTransporter.verify()
  return true
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function renderMessageHtml({ title, body, link, linkLabel = 'Open record' }) {
  const safeTitle = escapeHtml(title)
  const safeBody = escapeHtml(body || '').replace(/\n/g, '<br />')
  const safeLink = link ? escapeHtml(link) : null
  const safeLinkLabel = escapeHtml(linkLabel || 'Open record')
  return `<div style="font-family:Arial,sans-serif;color:#1f2937;max-width:640px;margin:0 auto">
    <div style="background:#1B2A4A;padding:20px;text-align:center">
      <h1 style="color:#D4AF37;margin:0;font-size:20px">ERP</h1>
    </div>
    <div style="padding:20px;background:#f9f9f9">
      <h2 style="color:#1B2A4A;margin:0 0 12px;font-size:18px">${safeTitle}</h2>
      <p style="margin:0 0 20px;line-height:1.5">${safeBody}</p>
      ${safeLink ? `<p style="margin:0 0 20px"><a href="${safeLink}" style="background:#0f766e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${safeLinkLabel}</a></p>` : ''}
    </div>
    <div style="padding:10px;text-align:center;color:#999;font-size:12px">
      This is an automated notification from ERP.
    </div>
  </div>`
}

function applySubjectTemplate(template, data, fallback) {
  if (!template) return fallback
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => data?.[key] ?? '')
}

async function sendDirectEmail({ to, cc, subject, html, text }) {
  const recipients = (Array.isArray(to) ? to : [to]).map((email) => String(email || '').trim()).filter(Boolean)
  const ccRecipients = (Array.isArray(cc) ? cc : [cc]).map((email) => String(email || '').trim()).filter(Boolean)
  if (!recipients.length) throw new Error('At least one email recipient is required')
  if (!subject) throw new Error('Email subject is required')

  const { transporter: transport, config } = await getTransporter()
  if (!transport) throw new Error('No SMTP configuration found')

  return transport.sendMail({
    from: fromAddress(config),
    to: recipients.join(', '),
    cc: ccRecipients.join(', ') || undefined,
    subject,
    html: html || (text ? escapeHtml(text).replace(/\n/g, '<br />') : ''),
    text: text || undefined,
  })
}

async function deliverAndLog({
  eventKey,
  source = 'event',
  subject,
  html,
  text,
  to,
  cc,
  data = {},
  link = null,
  body = null,
  resentFromId = null,
}) {
  const recipients = (Array.isArray(to) ? to : [to]).map((email) => String(email || '').trim()).filter(Boolean)
  const ccRecipients = (Array.isArray(cc) ? cc : [cc]).map((email) => String(email || '').trim()).filter(Boolean)
  if (!recipients.length) throw new Error('At least one email recipient is required')
  if (!subject) throw new Error('Email subject is required')

  const log = await NotificationLog.create({
    eventKey,
    source,
    subject,
    body: body ?? text ?? null,
    link,
    data,
    recipients,
    ccRecipients,
    status: 'pending',
    resentFromId,
  })

  try {
    const info = await sendDirectEmail({ to: recipients, cc: ccRecipients, subject, html, text })
    await log.update({
      status: 'sent',
      sentAt: new Date(),
      error: null,
      messageId: info.messageId || null,
    })
    return { sent: true, log, messageId: info.messageId }
  } catch (err) {
    await log.update({ status: 'failed', error: err.message, sentAt: new Date() })
    console.warn(`[Notification] Email send failed for ${eventKey}:`, err.message)
    return { sent: false, log, error: err.message }
  }
}

async function sendLoggedDirectEmail({
  eventKey = 'direct_email',
  source = 'direct',
  to,
  cc,
  subject,
  html,
  text,
  data = {},
  link = null,
  body = null,
}) {
  return deliverAndLog({ eventKey, source, subject, html, text, to, cc, data, link, body: body ?? text })
}

async function sendPreferenceEmail({
  eventKey,
  data = {},
  subject,
  html,
  text,
  body,
  recipients = [],
  ccRecipients = [],
  subjectTemplate = null,
}) {
  const finalSubject = applySubjectTemplate(subjectTemplate, data, subject || renderSubject(eventKey, data))
  const finalHtml = html || renderMessageHtml({ title: finalSubject, body: body || text || '', link: data.link })

  return deliverAndLog({
    eventKey,
    source: 'event',
    subject: finalSubject,
    html: finalHtml,
    text,
    to: recipients,
    cc: ccRecipients,
    data,
    link: data.link || null,
    body: body ?? text ?? null,
  })
}

async function sendNotification(eventKey, data) {
  const { NotificationPreference } = require('../models')
  const preference = await NotificationPreference.findOne({ where: { eventKey } })
  if (!preference || !preference.isEnabled) return null
  const result = await sendPreferenceEmail({
    eventKey,
    data,
    subject: renderSubject(eventKey, data),
    html: renderHtml(eventKey, data),
    recipients: preference.recipients || [],
    ccRecipients: preference.ccRecipients || [],
    subjectTemplate: preference.subjectTemplate,
  })
  return result.sent ? result.log : null
}

async function resendNotification(logId) {
  const log = await NotificationLog.findByPk(logId)
  if (!log) throw new Error('Log not found')

  const body = log.body || `Resent notification: ${log.subject}`
  const result = await deliverAndLog({
    eventKey: log.eventKey,
    source: 'resend',
    subject: log.subject,
    html: renderMessageHtml({ title: log.subject, body, link: log.link }),
    text: body,
    to: log.recipients || [],
    cc: log.ccRecipients || [],
    data: log.data || {},
    link: log.link || null,
    body,
    resentFromId: log.id,
  })
  if (!result.sent) throw new Error(result.error || 'Email resend failed')
  return result.log
}

module.exports = {
  resetTransporter,
  testConnection,
  sendNotification,
  sendPreferenceEmail,
  sendLoggedDirectEmail,
  resendNotification,
  sendDirectEmail,
  renderMessageHtml,
}
