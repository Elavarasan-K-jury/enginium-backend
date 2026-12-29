const { AppError, callInternalApi } = require('@aerospace/shared-utils')

const AUTH_SERVICE_URL = process.env.AUTH_SERVICE_URL || 'http://localhost:4001'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isUuid(value) {
  return UUID_PATTERN.test(String(value || '').trim())
}

async function findAssignableUsers() {
  let result
  try {
    result = await callInternalApi(`${AUTH_SERVICE_URL}/internal/users/assignable`)
  } catch (error) {
    throw new AppError(503, 'Unable to load users from auth service')
  }
  const users = Array.isArray(result?.data) ? result.data : []
  return users.filter((user) => user && user.isActive !== false)
}

function indexUsers(users) {
  return new Map((users || []).map((user) => [user.id, user]))
}

function fallbackUser(userId) {
  return {
    id: userId,
    name: 'Unknown user',
    email: null,
    employeeCode: null,
    isActive: false,
    role: null,
    department: null,
  }
}

module.exports = {
  AUTH_SERVICE_URL,
  UUID_PATTERN,
  isUuid,
  findAssignableUsers,
  indexUsers,
  fallbackUser,
}
