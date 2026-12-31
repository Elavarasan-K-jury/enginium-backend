'use strict'

const axios = require('axios')
const { getInternalApiConfig } = require('./internalApiClient')

function notificationServiceUrl() {
  if (process.env.NOTIFICATION_SERVICE_URL) return process.env.NOTIFICATION_SERVICE_URL.replace(/\/+$/, '')
  return `http://127.0.0.1:${process.env.NOTIFICATION_SERVICE_PORT || 4012}`
}

/**
 * Fire-and-forget dispatch of an in-app notification to the notification-service.
 * Never throws — notification failures must never break the business operation.
 *
 * @param {Object} payload
 * @param {string} payload.eventKey  e.g. 'material_inward', 'ecn_action_assigned'
 * @param {string} payload.title
 * @param {string} [payload.body]
 * @param {string} [payload.link]    frontend route to open on click
 * @param {Object} [payload.data]
 * @param {Object} [payload.target]  { userIds?: string[], userId?: string, role?: string, permissions?: string[] }
 */
async function notifyInApp(payload) {
  try {
    await axios.post(`${notificationServiceUrl()}/api/internal/notifications/dispatch`, payload, {
      headers: getInternalApiConfig(),
      timeout: 3000,
    })
    return true
  } catch (err) {
    console.warn('[notify] in-app dispatch failed:', err.message)
    return false
  }
}

/**
 * HTTP fallback for services that emitted an event but have no Kafka broker.
 * The notification-service maps the topic to its high-signal catalog and
 * ignores unknown topics.
 */
async function notifyEvent(topic, event) {
  try {
    await axios.post(`${notificationServiceUrl()}/api/internal/events`, { topic, event }, {
      headers: getInternalApiConfig(),
      timeout: 3000,
    })
    return true
  } catch (err) {
    console.warn('[notify] event dispatch failed:', err.message)
    return false
  }
}

async function notifyEmail(payload) {
  try {
    const response = await axios.post(`${notificationServiceUrl()}/api/internal/email`, payload, {
      headers: getInternalApiConfig(),
      timeout: 15000,
    })
    return Boolean(response.data?.data?.sent)
  } catch (err) {
    console.warn('[notify] email dispatch failed:', err.message)
    return false
  }
}

module.exports = { notifyInApp, notifyEvent, notifyEmail }
