const { Router } = require('express')
const { qualityController } = require('../controllers')
const { authenticate, requirePermission } = require('../middleware')

const router = Router()
router.use(authenticate)

router.get('/serials', requirePermission('QUALITY_INSPECTION_MOVEMENT_VIEW'), qualityController.searchInspectionSerials)
router.get('/board', requirePermission('QUALITY_INSPECTION_MOVEMENT_VIEW'), qualityController.getInspectionMovementBoard)
router.get('/serial/:serialNumber', requirePermission('QUALITY_INSPECTION_MOVEMENT_VIEW'), qualityController.getSerialInspectionMovement)

module.exports = router
