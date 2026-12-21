const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission } = require('../middleware')

const router = Router()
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
