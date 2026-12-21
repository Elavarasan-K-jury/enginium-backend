'use strict'

const { QueryTypes } = require('sequelize')
const { sequelize } = require('../models')

const ADMIN_SLUGS = new Set(['system-admin', 'super-admin'])

async function loadUsers({ roles = [], users = [], assigneeId = null }) {
  const roleList = [...new Set(roles.filter(Boolean))]
  const userList = [...new Set(users.filter(Boolean))]
  if (assigneeId) userList.push(String(assigneeId))
  if (!roleList.length && !userList.length) return []

  const clauses = []
  const replacements = {}
  if (roleList.length) {
    clauses.push('r.slug IN (:roles)')
    replacements.roles = roleList
  }
  if (userList.length) {
    clauses.push('u.id IN (:userIds)')
    replacements.userIds = userList
  }

  return sequelize.query(
    `SELECT u.id, u.email, r.slug AS "roleSlug"
     FROM users u
     LEFT JOIN roles r ON r.id = u.role_id
     WHERE u.deleted_at IS NULL
       AND u.is_active = TRUE
       AND (${clauses.join(' OR ')})`,
    {
      replacements,
      type: QueryTypes.SELECT,
    }
  )
}

async function loadPermissions(userIds, permissionSlug) {
  if (!userIds.length) return new Map()
  const rows = await sequelize.query(
    `SELECT u.id,
            BOOL_OR(r.slug IN (:adminSlugs)) AS "isAdmin",
            BOOL_OR(p.module = 'All' OR p.slug = :permissionSlug) AS "roleAllowed",
            BOOL_OR(up.can_view = TRUE AND (p2.module = 'All' OR p2.slug = :permissionSlug)) AS "userAllowed"
     FROM users u
     LEFT JOIN roles r ON r.id = u.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     LEFT JOIN permissions p ON p.id = rp.permission_id AND p.is_active = TRUE
     LEFT JOIN user_permissions up ON up.user_id = u.id
     LEFT JOIN permissions p2 ON p2.id = up.permission_id AND p2.is_active = TRUE
     WHERE u.id IN (:userIds)
     GROUP BY u.id`,
    {
      replacements: {
        userIds,
        adminSlugs: [...ADMIN_SLUGS],
        permissionSlug,
      },
      type: QueryTypes.SELECT,
    }
  )
  return new Map(rows.map((row) => [row.id, row]))
}

async function loadPlantAssignments(userIds) {
  if (!userIds.length) return new Map()
  const rows = await sequelize.query(
    `SELECT user_id AS "userId", plant_id AS "plantId"
     FROM user_plant_assignments
     WHERE user_id IN (:userIds)
       AND status = 'active'
       AND valid_from <= NOW()
       AND (valid_to IS NULL OR valid_to >= NOW())`,
    { replacements: { userIds }, type: QueryTypes.SELECT }
  )
  const byUser = new Map()
  for (const row of rows) {
    if (!byUser.has(row.userId)) byUser.set(row.userId, new Set())
    byUser.get(row.userId).add(row.plantId)
  }
  return byUser
}

async function resolveRecipients(rule, source, eventContext) {
  const config = rule.recipients || {}
  const roles = Array.isArray(config.roles) ? config.roles : []
  const users = Array.isArray(config.users) ? config.users : []
  const includeAssignee = config.includeAssignee !== false && Boolean(source.assigneeColumn)
  const assigneeId = includeAssignee ? eventContext.assigneeId : null
  const candidates = await loadUsers({ roles, users, assigneeId })
  if (!candidates.length) return []

  const userIds = candidates.map((candidate) => candidate.id)
  const [permissions, plantAssignments] = await Promise.all([
    loadPermissions(userIds, source.permissionSlug),
    loadPlantAssignments(userIds),
  ])

  return candidates.filter((candidate) => {
    const permission = permissions.get(candidate.id)
    const isAdmin = permission?.isAdmin || ADMIN_SLUGS.has(candidate.roleSlug)
    if (!isAdmin && !permission?.roleAllowed && !permission?.userAllowed) return false
    if (isAdmin || !eventContext.plantId) return true
    return Boolean(plantAssignments.get(candidate.id)?.has(eventContext.plantId))
  })
}

async function recipientOptions() {
  const [roles, users] = await Promise.all([
    sequelize.query(
      `SELECT slug, name FROM roles WHERE deleted_at IS NULL AND is_active = TRUE ORDER BY name ASC`,
      { type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT u.id, u.email, r.slug AS "roleSlug", r.name AS "roleName"
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.deleted_at IS NULL AND u.is_active = TRUE
       ORDER BY u.email ASC`,
      { type: QueryTypes.SELECT }
    ),
  ])
  return { roles, users }
}

module.exports = { resolveRecipients, recipientOptions }
