const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission } = require('../middleware')
const { config } = require('../config')

const router = Router()
router.use((req, res, next) => {
  if (config.features?.productionManpowerEfficiency === false) {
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
router.use(requirePermission('PRODUCTION_MANPOWER_EFFICIENCY_VIEW'))

router.get('/summary', productionController.getManpowerEfficiencySummary)
router.get('/work-orders', productionController.getManpowerEfficiencyWorkOrders)
router.get('/breakdown', productionController.getManpowerEfficiencyBreakdown)
router.get('/by-person', productionController.getManpowerEfficiencyByPerson)

module.exports = router
