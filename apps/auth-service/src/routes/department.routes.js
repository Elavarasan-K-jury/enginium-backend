const { Router } = require('express')
const { departmentController } = require('../controllers')
const { authenticate, requirePermission, requireAnyPermission, validateZod } = require('../middleware')
const { CreateDepartmentInput, UpdateDepartmentInput } = require('../schemas')
const { cacheMiddleware, invalidateCache } = require('@aerospace/shared-utils')

const router = Router()

router.use(authenticate)

router.get('/', requirePermission('DEPARTMENTS_VIEW'), cacheMiddleware('auth:departments', 60), departmentController.findAll)
router.post('/', requirePermission('DEPARTMENTS_CREATE'), validateZod(CreateDepartmentInput), invalidateCache('auth:departments'), departmentController.create)
router.get('/options', departmentController.getOptions)
router.get(
  '/overview',
  requireAnyPermission('CENTRALIZED_VIEW_VIEW', 'CENTRALIZED_VIEW_VIEW_ALL'),
  departmentController.getOverview
)
router.get('/:id', requirePermission('DEPARTMENTS_VIEW'), cacheMiddleware('auth:departments', 120), departmentController.findById)
router.put('/:id', requirePermission('DEPARTMENTS_EDIT'), validateZod(UpdateDepartmentInput), invalidateCache('auth:departments'), departmentController.update)
router.delete('/:id', requirePermission('DEPARTMENTS_DELETE'), invalidateCache('auth:departments'), departmentController.delete)
router.patch('/:id/status', requirePermission('DEPARTMENTS_EDIT'), invalidateCache('auth:departments'), departmentController.toggleStatus)

module.exports = router
