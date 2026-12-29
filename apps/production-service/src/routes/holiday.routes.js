const { Router } = require('express')
const { productionController } = require('../controllers')
const { authenticate, requirePermission, validateZod } = require('../middleware')
const { CreateHolidayInput, UpdateHolidayInput, BulkHolidayInput } = require('../schemas')

const router = Router()
router.use(authenticate)

router.get('/years', requirePermission('HOLIDAYS_VIEW'), productionController.getHolidayYears)
router.get('/calendar', requirePermission('HOLIDAYS_VIEW'), productionController.getHolidayCalendar)
router.get('/', requirePermission('HOLIDAYS_VIEW'), productionController.findAllHolidays)
router.post('/bulk', requirePermission('HOLIDAYS_MANAGE'), validateZod(BulkHolidayInput), productionController.bulkUploadHolidays)
router.post('/', requirePermission('HOLIDAYS_MANAGE'), validateZod(CreateHolidayInput), productionController.createHoliday)
router.put('/:id', requirePermission('HOLIDAYS_MANAGE'), validateZod(UpdateHolidayInput), productionController.updateHoliday)
router.delete('/:id', requirePermission('HOLIDAYS_MANAGE'), productionController.deleteHoliday)

module.exports = router
