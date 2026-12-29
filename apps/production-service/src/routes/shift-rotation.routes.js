const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission, validateZod } = require('../middleware')
const { CreateShiftRotationInput, UpdateShiftRotationInput } = require('../schemas')

const router = Router()
router.use(authenticate)

router.get('/groups', requirePermission('SHIFTS_ROTATION_VIEW'), productionController.findRotationGroups)
router.get('/employees', requirePermission('SHIFTS_ROTATION_VIEW'), productionController.findRotationEmployees)
router.get('/', requirePermission('SHIFTS_ROTATION_VIEW'), productionController.findAllRotations)
router.post('/', requirePermission('SHIFTS_ROTATION_MANAGE'), validateZod(CreateShiftRotationInput), productionController.createRotation)
router.put('/:id', requirePermission('SHIFTS_ROTATION_MANAGE'), validateZod(UpdateShiftRotationInput), productionController.updateRotation)
router.post('/:id/cancel', requirePermission('SHIFTS_ROTATION_MANAGE'), productionController.cancelRotation)

module.exports = router
