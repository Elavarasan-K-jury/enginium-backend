const { Router } = require('express')
const { activityLogController } = require('../controllers')
const { authenticate, requirePermission } = require('../middleware')
const { config } = require('../config')

const router = Router()

router.use((req, res, next) => {
  if (config.features?.adminActivityLogs === false) {
    res.status(404).json({
      success: false,
      code: 'MODULE_DISABLED',
      message: 'This module is not enabled for this installation.',
    })
    return
  }
  next()
})
router.use(authenticate)
router.get('/', requirePermission('AUDIT_LOGS_VIEW'), activityLogController.list)
router.get('/users', requirePermission('AUDIT_LOGS_VIEW'), activityLogController.users)

module.exports = router
