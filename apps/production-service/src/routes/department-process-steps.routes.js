const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission } = require('../middleware')
const { config } = require('../config')

const router = Router()
router.use((req, res, next) => {
  if (config.features?.productionDepartmentProcessSteps === false) {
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
router.get(
  '/',
  requirePermission([
    'PRODUCTION_DEPARTMENT_PROCESS_STEPS_VIEW',
    'PRODUCTION_DEPARTMENT_PROCESS_STEPS_VIEW_ALL',
  ]),
  productionController.findDepartmentProcessSteps
)

module.exports = router
