const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission, validateZod } = require('../middleware')
const { CreateShiftAssignmentInput } = require('../schemas')

const router = Router()
router.use(authenticate)

router.get('/users', requirePermission('SHIFTS_VIEW'), productionController.findAssignableShiftUsers)
router.get('/current', requirePermission('SHIFTS_VIEW'), productionController.findCurrentShiftAssignments)
router.get('/history', requirePermission('SHIFTS_VIEW'), productionController.findShiftAssignmentHistory)
router.get('/effective', requirePermission('SHIFTS_VIEW'), productionController.findEffectiveShiftAssignments)
router.post('/', requirePermission('SHIFTS_ASSIGN'), validateZod(CreateShiftAssignmentInput), productionController.assignShift)

module.exports = router
