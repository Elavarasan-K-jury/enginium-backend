const { sequelize } = require('../models')
const { getPlantSqlFilter } = require('@aerospace/shared-utils')

function numberValue(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function rate(completed, total) {
  if (!total) return 0
  return Math.round((completed / total) * 1000) / 10
}

function emptyUsers() {
  return { total: 0, loggedInToday: 0, notLoggedInToday: 0, attendanceRate: 0 }
}

function emptyProduction() {
  return {
    routeCards: 0,
    totalSteps: 0,
    pending: 0,
    inProgress: 0,
    onHold: 0,
    completed: 0,
    activeSteps: 0,
    completionRate: 0,
  }
}

function emptyEngineering() {
  return { processes: 0, products: 0 }
}

function emptyTraining() {
  return {
    total: 0,
    pending: 0,
    inProgress: 0,
    completed: 0,
    overdue: 0,
    completionRate: 0,
  }
}

function normalizeUsers(row) {
  const total = numberValue(row?.total)
  const loggedInToday = numberValue(row?.loggedInToday)
  const notLoggedInToday = numberValue(row?.notLoggedInToday)
  return { total, loggedInToday, notLoggedInToday, attendanceRate: rate(loggedInToday, total) }
}

function normalizeProduction(row) {
  const totalSteps = numberValue(row?.totalSteps)
  const completed = numberValue(row?.completed)
  return {
    routeCards: numberValue(row?.routeCards),
    totalSteps,
    pending: numberValue(row?.pending),
    inProgress: numberValue(row?.inProgress),
    onHold: numberValue(row?.onHold),
    completed,
    activeSteps: Math.max(0, totalSteps - completed),
    completionRate: rate(completed, totalSteps),
  }
}

function normalizeEngineering(row) {
  return { processes: numberValue(row?.processes), products: numberValue(row?.products) }
}

function normalizeTraining(row) {
  const total = numberValue(row?.total)
  const completed = numberValue(row?.completed)
  return {
    total,
    pending: numberValue(row?.pending),
    inProgress: numberValue(row?.inProgress),
    completed,
    overdue: numberValue(row?.overdue),
    completionRate: rate(completed, total),
  }
}

function departmentFilter(column, canViewAll, myDepartmentId) {
  if (canViewAll) return { clause: '', replacements: {} }
  return { clause: ` AND ${column} = :myDepartmentId`, replacements: { myDepartmentId } }
}

function mapRows(rows) {
  const map = new Map()
  for (const row of rows) {
    const key = row.departmentId ? String(row.departmentId) : null
    map.set(key, row)
  }
  return map
}

function statusFor(users, production, engineering, training) {
  if (production.onHold > 0 || training.overdue > 0) return 'attention'
  const hasData = users.total > 0 || production.totalSteps > 0 || engineering.processes > 0 || training.total > 0
  return hasData ? 'on_track' : 'no_data'
}

class DepartmentOverviewService {
  async getOverview(user) {
    const permissions = Array.isArray(user?.permissions) ? user.permissions : []
    const canViewAll = !!user?.allAccess
      || permissions.includes('ALL_ACCESS')
      || permissions.includes('SYSTEM_ADMIN')
      || permissions.includes('CENTRALIZED_VIEW_VIEW_ALL')
    const myDepartmentId = user?.departmentId ? String(user.departmentId) : null

    if (!canViewAll && !myDepartmentId) {
      return {
        generatedAt: new Date().toISOString(),
        scope: 'my_department',
        canViewAll: false,
        myDepartmentId: null,
        departments: [],
        unassigned: { production: emptyProduction(), engineering: emptyEngineering() },
      }
    }

    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)

    const deptScope = departmentFilter('id', canViewAll, myDepartmentId)
    const userScope = departmentFilter('department_id', canViewAll, myDepartmentId)
    const roleScope = departmentFilter('department_id', canViewAll, myDepartmentId)
    const prodScope = departmentFilter('l.department_id', canViewAll, myDepartmentId)
    const engScope = departmentFilter('pd.department_id', canViewAll, myDepartmentId)
    const trainingScope = departmentFilter('u.department_id', canViewAll, myDepartmentId)
    const prodPlant = getPlantSqlFilter('rc.plant_id')
    const engPlant = getPlantSqlFilter('pd.plant_id')
    const trainingPlant = getPlantSqlFilter('ta.plant_id')

    const [
      departmentsRes,
      usersRes,
      rolesRes,
      productionRes,
      engineeringRes,
      trainingRes,
    ] = await Promise.all([
      sequelize.query(
        `SELECT id, name, slug, is_active AS "isActive"
         FROM departments
         WHERE deleted_at IS NULL${deptScope.clause}
         ORDER BY is_active DESC, name ASC`,
        { replacements: deptScope.replacements }
      ),
      sequelize.query(
        `SELECT department_id AS "departmentId",
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE last_login_at >= :todayStart)::int AS "loggedInToday",
                COUNT(*) FILTER (WHERE last_login_at IS NULL OR last_login_at < :todayStart)::int AS "notLoggedInToday"
         FROM users
         WHERE deleted_at IS NULL AND is_active = true${userScope.clause}
         GROUP BY department_id`,
        { replacements: { ...userScope.replacements, todayStart } }
      ),
      sequelize.query(
        `SELECT department_id AS "departmentId", COUNT(*)::int AS total
         FROM roles
         WHERE deleted_at IS NULL${roleScope.clause}
         GROUP BY department_id`,
        { replacements: roleScope.replacements }
      ),
      sequelize.query(
        `SELECT l.department_id AS "departmentId",
                COUNT(DISTINCT l.route_card_id)::int AS "routeCards",
                COUNT(*)::int AS "totalSteps",
                COUNT(*) FILTER (WHERE lower(coalesce(l.status, 'pending')) NOT IN ('completed', 'in progress', 'on hold'))::int AS pending,
                COUNT(*) FILTER (WHERE lower(coalesce(l.status, 'pending')) = 'in progress')::int AS "inProgress",
                COUNT(*) FILTER (WHERE lower(coalesce(l.status, 'pending')) = 'on hold')::int AS "onHold",
                COUNT(*) FILTER (WHERE lower(coalesce(l.status, 'pending')) = 'completed')::int AS completed
         FROM route_card_lines l
         INNER JOIN route_cards rc ON rc.id = l.route_card_id AND rc.deleted_at IS NULL
         WHERE l.deleted_at IS NULL${prodScope.clause}${prodPlant.clause}
         GROUP BY l.department_id`,
        { replacements: { ...prodScope.replacements, ...prodPlant.replacements } }
      ),
      sequelize.query(
        `SELECT pd.department_id AS "departmentId",
                COUNT(*)::int AS processes,
                COUNT(DISTINCT pd.product_id)::int AS products
         FROM process_details pd
         WHERE pd.deleted_at IS NULL${engScope.clause}${engPlant.clause}
         GROUP BY pd.department_id`,
        { replacements: { ...engScope.replacements, ...engPlant.replacements } }
      ),
      sequelize.query(
        `SELECT u.department_id AS "departmentId",
                COUNT(*) FILTER (WHERE ta.status <> 'cancelled')::int AS total,
                COUNT(*) FILTER (WHERE ta.status = 'pending')::int AS pending,
                COUNT(*) FILTER (WHERE ta.status = 'in_progress')::int AS "inProgress",
                COUNT(*) FILTER (WHERE ta.status = 'completed')::int AS completed,
                COUNT(*) FILTER (
                  WHERE ta.status <> 'cancelled'
                    AND ta.status <> 'completed'
                    AND ta.due_date IS NOT NULL
                    AND ta.due_date < CURRENT_DATE
                )::int AS overdue
         FROM training_assignments ta
         INNER JOIN users u ON u.id = ta.user_id AND u.deleted_at IS NULL AND u.is_active = true
         WHERE ta.deleted_at IS NULL${trainingScope.clause}${trainingPlant.clause}
         GROUP BY u.department_id`,
        { replacements: { ...trainingScope.replacements, ...trainingPlant.replacements } }
      ),
    ])

    const departments = departmentsRes[0] || []
    const userRows = usersRes[0] || []
    const roleRows = rolesRes[0] || []
    const productionRows = productionRes[0] || []
    const engineeringRows = engineeringRes[0] || []
    const trainingRows = trainingRes[0] || []

    const usersByDept = mapRows(userRows)
    const rolesByDept = new Map(roleRows.map((row) => [row.departmentId ? String(row.departmentId) : null, numberValue(row.total)]))
    const productionByDept = mapRows(productionRows)
    const engineeringByDept = mapRows(engineeringRows)
    const trainingByDept = mapRows(trainingRows)

    const mappedDepartments = departments.map((dept) => {
      const id = String(dept.id)
      const users = usersByDept.has(id) ? normalizeUsers(usersByDept.get(id)) : emptyUsers()
      const production = productionByDept.has(id) ? normalizeProduction(productionByDept.get(id)) : emptyProduction()
      const engineering = engineeringByDept.has(id) ? normalizeEngineering(engineeringByDept.get(id)) : emptyEngineering()
      const training = trainingByDept.has(id) ? normalizeTraining(trainingByDept.get(id)) : emptyTraining()
      return {
        id,
        name: dept.name,
        slug: dept.slug,
        isActive: dept.isActive !== false,
        roles: rolesByDept.get(id) || 0,
        users,
        production,
        engineering,
        training,
        status: statusFor(users, production, engineering, training),
      }
    })

    const unassignedProduction = productionByDept.has(null)
      ? normalizeProduction(productionByDept.get(null))
      : emptyProduction()
    const unassignedEngineering = engineeringByDept.has(null)
      ? normalizeEngineering(engineeringByDept.get(null))
      : emptyEngineering()

    return {
      generatedAt: new Date().toISOString(),
      scope: canViewAll ? 'all' : 'my_department',
      canViewAll,
      myDepartmentId,
      departments: mappedDepartments,
      unassigned: canViewAll
        ? { production: unassignedProduction, engineering: unassignedEngineering }
        : { production: emptyProduction(), engineering: emptyEngineering() },
    }
  }
}

module.exports = { DepartmentOverviewService, departmentOverviewService: new DepartmentOverviewService() }
