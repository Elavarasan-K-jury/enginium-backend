const { Router } = require('express')
const { qualityController } = require('../controllers')
const { authenticate, requirePermission } = require('../middleware')
const { config } = require('../config')

const router = Router()
router.use((req, res, next) => {
  if (config.features?.qualityInspectionMovement === false) {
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

router.get('/serials', requirePermission('QUALITY_INSPECTION_MOVEMENT_VIEW'), qualityController.searchInspectionSerials)
router.get('/board', requirePermission('QUALITY_INSPECTION_MOVEMENT_VIEW'), qualityController.getInspectionMovementBoard)
router.get('/serial/:serialNumber', requirePermission('QUALITY_INSPECTION_MOVEMENT_VIEW'), qualityController.getSerialInspectionMovement)

module.exports = router
