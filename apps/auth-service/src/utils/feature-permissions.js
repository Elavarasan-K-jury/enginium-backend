const { config } = require('../config')

function isFeaturePermissionHidden(slug) {
  if (!slug) return false
  const features = config.features || {}
  if (features.designDevelopment === false && (slug === 'SECTION_DESIGN' || slug.startsWith('DESIGN_'))) {
    return true
  }
  if (features.engineeringDrawings === false && (slug === 'ENGINEERING_DRAWING' || slug.startsWith('ENGINEERING_DRAWING_'))) {
    return true
  }
  if (features.productionDepartmentProcessSteps === false && slug.startsWith('PRODUCTION_DEPARTMENT_PROCESS_STEPS_')) {
    return true
  }
  if (features.productionManpowerEfficiency === false && slug.startsWith('PRODUCTION_MANPOWER_EFFICIENCY_')) {
    return true
  }
  if (features.qualityInspectionMovement === false && slug.startsWith('QUALITY_INSPECTION_MOVEMENT_')) {
    return true
  }
  if (slug.startsWith('TAT_REMINDER_')) {
    const alertsHidden = features.adminTatAlerts === false
    const remindersHidden = features.settingsTatReminders === false
    if (alertsHidden && remindersHidden) return true
    if (alertsHidden && ['TAT_REMINDER_VIEW_ALL', 'TAT_REMINDER_ACKNOWLEDGE', 'TAT_REMINDER_DISMISS', 'TAT_REMINDER_EXPORT'].includes(slug)) {
      return true
    }
    if (remindersHidden && ['TAT_REMINDER_CREATE', 'TAT_REMINDER_EDIT', 'TAT_REMINDER_DELETE'].includes(slug)) {
      return true
    }
  }
  return false
}

function filterVisiblePermissions(permissions) {
  return permissions.filter((permission) => !isFeaturePermissionHidden(permission.slug))
}

module.exports = { isFeaturePermissionHidden, filterVisiblePermissions }
