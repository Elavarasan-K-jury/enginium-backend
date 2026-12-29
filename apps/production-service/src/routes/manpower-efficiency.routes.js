const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission } = require('../middleware')

const router = Router()
router.use(authenticate)
router.use(requirePermission('PRODUCTION_MANPOWER_EFFICIENCY_VIEW'))

router.get('/summary', productionController.getManpowerEfficiencySummary)
router.get('/work-orders', productionController.getManpowerEfficiencyWorkOrders)
router.get('/breakdown', productionController.getManpowerEfficiencyBreakdown)
router.get('/by-person', productionController.getManpowerEfficiencyByPerson)

module.exports = router
