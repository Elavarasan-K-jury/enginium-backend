'use strict'

const { QueryTypes } = require('sequelize')
const { AppError, NotFoundError } = require('@aerospace/shared-utils')
const { Notification, NotificationPreference, NotificationSetting, SINGLETON_ID, sequelize } = require('../models')
const { sendPreferenceEmail, renderMessageHtml } = require('./emailService')
const { getDefinitionByKey, buildFromTopic, buildPayloadFromEventKey } = require('../events/catalog')

const FRONTEND_URL = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')

async function getSettings() {
  const [settings] = await NotificationSetting.findOrCreate({
    where: { id: SINGLETON_ID },
    defaults: { id: SINGLETON_ID, inAppEnabled: true },
  })
  return settings
}

async function updateSettings(patch) {
  const settings = await getSettings()
  await settings.update(patch)
  return settings
}

function normalizeTarget(target = {}) {
  if (!target) return {}
  const roles = new Set()
  if (Array.isArray(target.roles)) target.roles.filter(Boolean).forEach((role) => roles.add(role))
  if (target.role) roles.add(target.role)
  const userIds = new Set()
  if (Array.isArray(target.userIds)) target.userIds.filter(Boolean).forEach((id) => userIds.add(String(id)))
  if (target.userId) userIds.add(String(target.userId))
  const permissions = new Set()
  if (Array.isArray(target.permissions)) target.permissions.filter(Boolean).forEach((permission) => permissions.add(permission))
  if (target.permission) permissions.add(target.permission)
  return { roles: [...roles], userIds: [...userIds], permissions: [...permissions] }
}

async function resolveRecipients(target = {}) {
  const { roles, userIds, permissions } = normalizeTarget(target)
  if (!roles.length && !userIds.length && !permissions.length) return []

  const clauses = []
  const replacements = {}
  if (roles.length) {
    clauses.push('r.slug IN (:roles)')
    replacements.roles = roles
  }
  if (userIds.length) {
    clauses.push('u.id IN (:userIds)')
    replacements.userIds = userIds
  }
  if (permissions.length) {
    clauses.push(`EXISTS (
      SELECT 1
      FROM role_permissions rp
      JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = u.role_id
        AND (p.slug IN (:permissionSlugs) OR p.slug = 'ALL_ACCESS')
    )`)
    replacements.permissionSlugs = permissions
  }

  const rows = await sequelize.query(
    `SELECT u.id, u.email, r.slug AS "roleSlug"
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.deleted_at IS NULL
       AND u.is_active = TRUE
       AND (${clauses.join(' OR ')})`,
    { replacements, type: QueryTypes.SELECT }
  )

  const byId = new Map()
  for (const row of rows) {
    if (!byId.has(row.id)) byId.set(row.id, row)
  }
  return [...byId.values()]
}

function resolveTitle(payload, definition, data) {
  if (payload.title) return payload.title
  if (definition?.title) return definition.title(data)
  return null
}

function resolveBody(payload, definition, data) {
  if (payload.body) return payload.body
  if (definition?.body) return definition.body(data)
  return ''
}

function resolveTarget(payload, definition, data) {
  if (payload.target) return payload.target
  if (definition?.target) return definition.target(data)
  if (definition?.targetRoles?.length) return { roles: definition.targetRoles }
  return null
}

function absoluteLink(link) {
  if (!link) return null
  return /^https?:\/\//i.test(link) ? link : `${FRONTEND_URL}${link.startsWith('/') ? '' : '/'}${link}`
}

async function dispatchInApp(payload, title, body, target) {
  const settings = await getSettings()
  if (!settings.inAppEnabled) return { skipped: true, reason: 'in-app notifications are disabled' }

  const recipients = await resolveRecipients(target)
  if (!recipients.length) return { skipped: true, reason: 'no in-app recipients resolved' }

  await Notification.bulkCreate(
    recipients.map((recipient) => ({
      eventKey: payload.eventKey,
      title,
      body: body || null,
      link: payload.link || null,
      data: payload.data || {},
      userId: recipient.id,
    }))
  )

  return { created: recipients.length, recipients: recipients.map((recipient) => recipient.id) }
}

async function dispatchEmail(payload, title, body, target) {
  const preference = await NotificationPreference.findOne({ where: { eventKey: payload.eventKey } })
  if (!preference || !preference.isEnabled) return { skipped: true, reason: 'email notifications are disabled' }

  const configured = (preference.recipients || []).map((email) => String(email || '').trim()).filter(Boolean)
  let recipients = configured
  if (!recipients.length && target) {
    const resolved = await resolveRecipients(target)
    recipients = [...new Set(resolved.map((recipient) => recipient.email).filter(Boolean))]
  }
  if (!recipients.length) return { skipped: true, reason: 'no email recipients configured or resolvable' }

  const ccRecipients = (preference.ccRecipients || []).map((email) => String(email || '').trim()).filter(Boolean)
  const link = absoluteLink(payload.link)
  const html = renderMessageHtml({ title, body, link })

  try {
    const result = await sendPreferenceEmail({
      eventKey: payload.eventKey,
      data: { ...(payload.data || {}), link },
      subject: title,
      html,
      body,
      recipients,
      ccRecipients,
      subjectTemplate: preference.subjectTemplate,
    })
    return {
      sent: result.sent,
      error: result.error,
      recipients,
      logId: result.log?.id,
      messageId: result.messageId,
    }
  } catch (err) {
    console.warn(`[Notification] Email dispatch failed for ${payload.eventKey}:`, err.message)
    return { sent: false, error: err.message, recipients }
  }
}

async function dispatch(payload = {}) {
  const eventKey = payload.eventKey
  if (!eventKey) throw new AppError(400, 'eventKey is required')

  const definition = getDefinitionByKey(eventKey)
  const data = payload.data || {}
  const title = resolveTitle(payload, definition, data)
  if (!title) throw new AppError(400, 'title is required')

  const body = resolveBody(payload, definition, data)
  const target = resolveTarget(payload, definition, data)
  const requestedChannels = Array.isArray(payload.channels) ? payload.channels : null
  const channels = requestedChannels || (definition ? ['in_app', 'email'] : ['in_app'])

  const result = { eventKey, channels: {} }
  if (channels.includes('in_app')) {
    result.channels.inApp = await dispatchInApp({ ...payload, eventKey }, title, body, target)
  }
  if (channels.includes('email')) {
    result.channels.email = await dispatchEmail({ ...payload, eventKey }, title, body, target)
  }
  return result
}

async function dispatchTopic(topic, data = {}) {
  const payload = buildFromTopic(topic, data)
  if (!payload) return { skipped: true, reason: 'unknown notification topic' }
  return dispatch(payload)
}

async function dispatchEventKey(eventKey, data = {}) {
  const payload = buildPayloadFromEventKey(eventKey, data) || { eventKey, data, channels: ['in_app'] }
  return dispatch(payload)
}

async function listForUser(userId, limit = 20) {
  const settings = await getSettings()
  const [notifications, unreadCount] = await Promise.all([
    Notification.findAll({ where: { userId }, order: [['createdAt', 'DESC']], limit }),
    Notification.count({ where: { userId, readAt: null } }),
  ])
  return { enabled: settings.inAppEnabled, unreadCount, notifications }
}

async function markRead(userId, id) {
  const notification = await Notification.findOne({ where: { id, userId } })
  if (!notification) throw new NotFoundError('Notification')
  if (!notification.readAt) await notification.update({ readAt: new Date() })
  return notification
}

async function markAllRead(userId) {
  await Notification.update({ readAt: new Date() }, { where: { userId, readAt: null } })
}

module.exports = {
  getSettings,
  updateSettings,
  resolveRecipients,
  dispatch,
  dispatchTopic,
  dispatchEventKey,
  listForUser,
  markRead,
  markAllRead,
}
