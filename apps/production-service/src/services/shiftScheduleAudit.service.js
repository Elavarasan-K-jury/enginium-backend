const { getInternalApiConfig } = require('@aerospace/shared-utils')
const { AUTH_SERVICE_URL } = require('./shiftUser.service')

async function recordShiftScheduleAudit(actor = {}, action, details = {}) {
  const event = {
    userId: actor.id || null,
    roleSlug: actor.roleSlug || null,
    departmentId: actor.departmentId || null,
    plantId: actor.plantId || null,
    service: 'production',
    module: 'Shifts',
    action,
    method: actor.method || 'POST',
    path: actor.path || '',
    statusCode: actor.statusCode || 200,
    success: true,
    ipAddress: actor.ip || null,
    userAgent: actor.userAgent || null,
    sessionId: actor.sid || null,
    details,
  }

  try {
    const response = await fetch(`${AUTH_SERVICE_URL}/internal/activity-logs`, {
      method: 'POST',
      headers: {
        ...getInternalApiConfig(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ events: [event] }),
    })
    if (!response.ok) {
      throw new Error(`auth-service responded with ${response.status}`)
    }
  } catch (error) {
    console.error('[shift-schedule-audit] Failed to record activity log:', error.message)
  }
}

module.exports = { recordShiftScheduleAudit }
