const { Router } = require('express')
const { settingsController } = require('../controllers')
const { authenticate, requirePermission, validateZod } = require('../middleware')
const { UpdateNameConfigurationInput } = require('../schemas')
const { cacheMiddleware, invalidateCache } = require('@aerospace/shared-utils')
const { config } = require('../config')

const NAME_CONFIG_CACHE_PREFIX = [
  'settings:name-configs',
  config.features?.productionDepartmentProcessSteps === false ? '0' : '1',
  config.features?.productionManpowerEfficiency === false ? '0' : '1',
  config.features?.qualityInspectionMovement === false ? '0' : '1',
  config.features?.adminTatAlerts === false ? '0' : '1',
  config.features?.adminActivityLogs === false ? '0' : '1',
  config.features?.settingsTatReminders === false ? '0' : '1',
].join(':')

const router = Router()
router.use(authenticate)

router.get('/', cacheMiddleware(NAME_CONFIG_CACHE_PREFIX, 300), settingsController.findAllNameConfigurations)
router.put('/', requirePermission('SETTINGS_NAME_CONFIG_MANAGE'), validateZod(UpdateNameConfigurationInput), invalidateCache(NAME_CONFIG_CACHE_PREFIX), settingsController.updateNameConfigurations)
router.post('/reset', requirePermission('SETTINGS_NAME_CONFIG_MANAGE'), invalidateCache(NAME_CONFIG_CACHE_PREFIX), settingsController.resetNameConfigurations)

module.exports = router
