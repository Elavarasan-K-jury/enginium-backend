const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission, validateZod } = require('../middleware')
const { CreateShiftInput, UpdateShiftInput } = require('../schemas')
const { cacheMiddleware, invalidateCache } = require('@aerospace/shared-utils')

const router = Router()
router.use(authenticate)

router.get('/', requirePermission('SHIFTS_VIEW'), cacheMiddleware('production:shifts', 60), productionController.findAllShifts)
router.post('/', requirePermission('SHIFTS_CREATE'), validateZod(CreateShiftInput), invalidateCache('production:shifts'), productionController.createShift)
router.get('/:id', requirePermission('SHIFTS_VIEW'), cacheMiddleware('production:shifts', 120), productionController.findShiftById)
router.put('/:id', requirePermission('SHIFTS_EDIT'), validateZod(UpdateShiftInput), invalidateCache('production:shifts'), productionController.updateShift)
router.delete('/:id', requirePermission('SHIFTS_DELETE'), invalidateCache('production:shifts'), productionController.deleteShift)

module.exports = router
