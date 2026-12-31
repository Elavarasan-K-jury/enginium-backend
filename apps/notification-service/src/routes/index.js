'use strict'

const express = require('express')
const router = express.Router()
const ctrl = require('../controllers/notification.controller')
const inapp = require('../controllers/inapp.controller')
const { requireAuth, requireInternal } = require('../middleware')
const { requirePermission } = require('@aerospace/shared-utils')

/* ─── In-app notifications ─── */
router.get('/settings', requireAuth, inapp.getSettings)
router.put('/settings', requirePermission('SETTINGS_NOTIFICATION_MANAGE'), inapp.updateSettings)
router.patch('/read-all', requireAuth, inapp.markAllRead)
router.patch('/:id/read', requireAuth, inapp.markRead)
router.get('/', requireAuth, inapp.list)

/* ─── Internal service-to-service dispatch ─── */
router.post('/internal/notifications/dispatch', requireInternal, inapp.dispatch)
router.post('/internal/events', requireInternal, ctrl.dispatchInternalEvent)
router.post('/internal/email', requireInternal, ctrl.sendInternalEmail)

/* ─── TAT reminders ─── */
router.use('/tat', require('./tat.routes'))

/* ─── Email / preferences / logs ─── */
const canManageNotifications = requirePermission('SETTINGS_NOTIFICATION_MANAGE')

router.get('/smtp', requireAuth, canManageNotifications, ctrl.getSmtpConfig)
router.post('/smtp', requireAuth, canManageNotifications, ctrl.saveSmtpConfig)
router.post('/smtp/test', requireAuth, canManageNotifications, ctrl.testSmtp)

router.get('/preferences', requireAuth, canManageNotifications, ctrl.getPreferences)
router.put('/preferences/:eventKey', requireAuth, canManageNotifications, ctrl.updatePreference)

router.get('/logs', requireAuth, canManageNotifications, ctrl.getLogs)
router.post('/logs/:id/resend', requireAuth, canManageNotifications, ctrl.resendEmail)

router.post('/test-email', requireAuth, canManageNotifications, ctrl.sendTestEmail)

/* ─── Support tickets (proxied to the Master Controller, device auth) ─── */
router.use(require('./support.routes'))

module.exports = router
