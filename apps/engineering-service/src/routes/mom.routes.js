const { Router } = require('express')
const { engineeringController } = require('../controllers')
const { authenticate, requirePermission, validateZod } = require('../middleware')
const { CreateMomInput, UpdateMomInput, AttestMomInput } = require('../schemas')

const router = Router()
router.use(authenticate)

router.get('/', requirePermission('ENGINEERING_MOM_VIEW'), engineeringController.findAllMoms)
router.post('/', requirePermission('ENGINEERING_MOM_CREATE'), validateZod(CreateMomInput), engineeringController.createMom)
router.post('/:id/attest', requirePermission('MOM_ATTEST'), validateZod(AttestMomInput), engineeringController.attestMom)
router.get('/:id', requirePermission('ENGINEERING_MOM_VIEW'), engineeringController.findMomById)
router.put('/:id', requirePermission('ENGINEERING_MOM_EDIT'), validateZod(UpdateMomInput), engineeringController.updateMom)
router.delete('/:id', requirePermission('ENGINEERING_MOM_DELETE'), engineeringController.deleteMom)

module.exports = router
