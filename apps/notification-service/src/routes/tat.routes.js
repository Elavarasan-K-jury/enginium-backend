'use strict'

const express = require('express')
const router = express.Router()
const ctrl = require('../controllers/tat.controller')
const { requireAuth } = require('../middleware')
const { requirePermission } = require('@aerospace/shared-utils')
const { config } = require('../config')

const canView = requirePermission(['TAT_REMINDER_VIEW', 'TAT_REMINDER_VIEW_ALL'])
const canManageRules = requirePermission(['TAT_REMINDER_CREATE', 'TAT_REMINDER_EDIT', 'TAT_REMINDER_VIEW_ALL'])

router.use((req, res, next) => {
  const alertsEnabled = config.features?.adminTatAlerts !== false
  const remindersEnabled = config.features?.settingsTatReminders !== false
  const blocked = (!alertsEnabled && !remindersEnabled)
    || (!alertsEnabled && req.path.startsWith('/events'))
    || (!remindersEnabled && (req.path.startsWith('/rules') || req.path.startsWith('/recipient-options')))
  if (blocked) {
    res.status(404).json({
      success: false,
      code: 'MODULE_DISABLED',
      message: 'This module is not enabled for this installation.',
    })
    return
  }
  next()
})

router.get('/sources', requireAuth, canView, ctrl.sources)
router.get('/recipient-options', requireAuth, requirePermission(['TAT_REMINDER_CREATE', 'TAT_REMINDER_EDIT']), ctrl.recipientOptions)

router.get('/rules', requireAuth, canManageRules, ctrl.listRules)
router.post('/rules', requireAuth, requirePermission('TAT_REMINDER_CREATE'), ctrl.createRule)
router.get('/rules/:id', requireAuth, canManageRules, ctrl.getRule)
router.patch('/rules/:id', requireAuth, requirePermission('TAT_REMINDER_EDIT'), ctrl.updateRule)
router.delete('/rules/:id', requireAuth, requirePermission('TAT_REMINDER_DELETE'), ctrl.deleteRule)
router.get('/rules/:id/preview', requireAuth, requirePermission(['TAT_REMINDER_CREATE', 'TAT_REMINDER_EDIT']), ctrl.preview)

router.get('/events/export', requireAuth, requirePermission(['TAT_REMINDER_EXPORT', 'TAT_REMINDER_VIEW_ALL']), ctrl.exportEvents)
router.get('/events/summary', requireAuth, canView, ctrl.summary)
router.get('/events', requireAuth, canView, ctrl.listEvents)
router.post('/events/:id/acknowledge', requireAuth, requirePermission(['TAT_REMINDER_ACKNOWLEDGE', 'TAT_REMINDER_VIEW_ALL']), ctrl.acknowledge)
router.post('/events/:id/dismiss', requireAuth, requirePermission(['TAT_REMINDER_DISMISS', 'TAT_REMINDER_VIEW_ALL']), ctrl.dismiss)

router.get('/runs', requireAuth, canView, ctrl.listRuns)
router.post('/run', requireAuth, requirePermission('TAT_REMINDER_EDIT'), ctrl.runNow)

module.exports = router
