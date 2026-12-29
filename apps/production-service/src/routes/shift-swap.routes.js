const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission, validateZod } = require('../middleware')
const { CreateShiftSwapInput, UpdateShiftSwapInput } = require('../schemas')

const router = Router()
router.use(authenticate)

router.get('/employees', requirePermission('SHIFTS_ROTATION_VIEW'), productionController.findSwapEmployees)
router.get('/', requirePermission('SHIFTS_ROTATION_VIEW'), productionController.findAllSwaps)
router.post('/', requirePermission('SHIFTS_ROTATION_MANAGE'), validateZod(CreateShiftSwapInput), productionController.createSwap)
router.put('/:id', requirePermission('SHIFTS_ROTATION_MANAGE'), validateZod(UpdateShiftSwapInput), productionController.updateSwap)
router.post('/:id/cancel', requirePermission('SHIFTS_ROTATION_MANAGE'), productionController.cancelSwap)

module.exports = router
