'use strict'

const { QueryTypes } = require('sequelize')
const { sequelize } = require('../models')

const sources = [
  {
    key: 'material.purchase_order',
    module: 'Material',
    label: 'Purchase Order',
    from: 'purchase_orders',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: 'status',
    refColumn: 'po_number',
    openStatuses: ['draft', 'approved'],
    closedStatuses: ['closed', 'cancelled'],
    dueFields: [
      { column: 'required_date', label: 'Required Date' },
      { column: 'not_later_date', label: 'Not Later Date' },
    ],
    startFields: [
      { column: 'po_date', label: 'PO Date' },
      { column: 'created_at', label: 'Created At' },
    ],
    defaultDueField: 'required_date',
    defaultStartField: 'po_date',
    link: '/dashboard/material-management/purchase-orders',
    permissionSlug: 'PURCHASE_ORDERS_VIEW',
    roleHint: 'procurement-officer',
  },
  {
    key: 'material.outsourcing_order',
    module: 'Material',
    label: 'Outsourcing Order',
    from: 'outsourcing_orders',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: 'status',
    refColumn: 'outsourcing_po_number',
    openStatuses: ['draft', 'approved'],
    closedStatuses: ['closed', 'cancelled'],
    dueFields: [
      { column: 'required_date', label: 'Required Date' },
      { column: 'not_later_date', label: 'Not Later Date' },
    ],
    startFields: [
      { column: 'po_date', label: 'PO Date' },
      { column: 'created_at', label: 'Created At' },
    ],
    defaultDueField: 'required_date',
    defaultStartField: 'po_date',
    link: '/dashboard/material-management/outsourcing',
    permissionSlug: 'OUTSOURCING_ORDERS_VIEW',
    roleHint: 'procurement-officer',
  },
  {
    key: 'material.order_register',
    module: 'Material',
    label: 'Order Register',
    from: 'order_registers',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: 'status',
    refColumn: 'order_number',
    openStatuses: ['pending'],
    closedStatuses: ['closed', 'cancelled'],
    dueFields: [{ column: 'expected_date', label: 'Expected Date' }],
    startFields: [{ column: 'created_at', label: 'Created At' }],
    defaultDueField: 'expected_date',
    defaultStartField: 'created_at',
    link: '/dashboard/material-management/order-register',
    permissionSlug: 'ORDER_REGISTER_VIEW',
    roleHint: 'procurement-officer',
  },
  {
    key: 'production.machine_schedule',
    module: 'Production',
    label: 'Machine Schedule',
    from: 'machine_schedules',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: 'status',
    refColumn: 'schedule_id',
    openStatuses: ['Scheduled', 'In Progress'],
    closedStatuses: ['Completed', 'Cancelled'],
    dueFields: [{ column: 'scheduled_date', label: 'Scheduled Date' }],
    startFields: [{ column: 'created_at', label: 'Created At' }],
    defaultDueField: 'scheduled_date',
    defaultStartField: 'created_at',
    link: '/dashboard/production/machine-schedule',
    permissionSlug: 'PRODUCTION_MACHINE_SCHEDULE_VIEW',
    roleHint: 'shop-floor-supervisor',
    assigneeColumn: 'assigned_user_id',
  },
  {
    key: 'maintenance.planned_maintenance',
    module: 'Maintenance',
    label: 'Planned Maintenance',
    from: 'planned_maintenances',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: 'status',
    refColumn: 'pm_id',
    openStatuses: ['Active'],
    closedStatuses: ['Completed', 'Inactive', 'Cancelled'],
    dueFields: [{ column: 'next_due_date', label: 'Next Due Date' }],
    startFields: [
      { column: 'last_done_date', label: 'Last Done Date' },
      { column: 'created_at', label: 'Created At' },
    ],
    defaultDueField: 'next_due_date',
    defaultStartField: 'last_done_date',
    link: '/dashboard/maintenance/planned-maintenance',
    permissionSlug: 'MAINTENANCE_PLANNED_MAINTENANCE_VIEW',
    roleHint: 'shop-floor-supervisor',
  },
  {
    key: 'quality.calibration_plan',
    module: 'Quality',
    label: 'Calibration Plan',
    from: 'calibration_plans',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: null,
    refColumn: 'calibration_id',
    openStatuses: [],
    closedStatuses: [],
    dueFields: [{ column: 'next_due_date', label: 'Next Due Date' }],
    startFields: [
      { column: 'last_calibration_date', label: 'Last Calibration Date' },
      { column: 'created_at', label: 'Created At' },
    ],
    defaultDueField: 'next_due_date',
    defaultStartField: 'last_calibration_date',
    link: '/dashboard/quality/calibration-plan',
    permissionSlug: 'QUALITY_CALIBRATION_PLAN_VIEW',
    roleHint: 'qa-inspector',
  },
  {
    key: 'quality.ncr',
    module: 'Quality',
    label: 'NCR / CAPA',
    from: 'ncrs',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: 'status',
    refColumn: 'ncr_no',
    openStatuses: ['Open', 'Disposition', 'RCA', 'CAPA', 'Verification'],
    closedStatuses: ['Closed', 'Cancelled'],
    dueFields: [{ column: 'capa_due_date', label: 'CAPA Due Date' }],
    startFields: [
      { column: 'reported_date', label: 'Reported Date' },
      { column: 'created_at', label: 'Created At' },
    ],
    defaultDueField: 'capa_due_date',
    defaultStartField: 'reported_date',
    link: '/dashboard/quality/non-conformance',
    permissionSlug: 'QUALITY_NCR_VIEW',
    roleHint: 'qa-inspector',
  },
  {
    key: 'quality.capa',
    module: 'Quality',
    label: 'CAPA Record',
    from: 'capa_records c LEFT JOIN non_conformance_reports n ON n.id = c.ncr_id',
    prefix: 'c.',
    idColumn: 'c.id',
    plantColumn: 'c.plant_id',
    deletedColumn: 'c.deleted_at',
    statusColumn: 'c.status',
    refColumn: null,
    refExpression: "COALESCE(n.nc_number || ' - CAPA', 'CAPA Record')",
    openStatuses: ['open', 'in_progress'],
    closedStatuses: ['verified', 'closed'],
    dueFields: [{ column: 'due_date', label: 'CAPA Due Date' }],
    startFields: [{ column: 'created_at', label: 'Created At' }],
    defaultDueField: 'due_date',
    defaultStartField: 'created_at',
    link: '/dashboard/quality/non-conformance',
    permissionSlug: 'QUALITY_NCR_VIEW',
    roleHint: 'qa-inspector',
  },
  {
    key: 'quality.eight_d_report',
    module: 'Quality',
    label: '8D Report',
    from: 'eight_d_reports',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: 'status',
    refColumn: 'report_no',
    openStatuses: ['draft', 'in_progress', 'pending_verification'],
    closedStatuses: ['closed'],
    dueFields: [{ column: 'target_closure_date', label: 'Target Closure Date' }],
    startFields: [
      { column: 'date_of_complaint', label: 'Complaint Date' },
      { column: 'created_at', label: 'Created At' },
    ],
    defaultDueField: 'target_closure_date',
    defaultStartField: 'date_of_complaint',
    link: '/dashboard/quality/eight-d-report',
    permissionSlug: 'QUALITY_NCR_VIEW',
    roleHint: 'qa-inspector',
  },
  {
    key: 'quality.eight_d_action',
    module: 'Quality',
    label: '8D Corrective Action',
    from: 'eight_d_corrective_actions a LEFT JOIN eight_d_reports r ON r.id = a.report_id',
    prefix: 'a.',
    idColumn: 'a.id',
    plantColumn: 'a.plant_id',
    deletedColumn: 'a.deleted_at',
    statusColumn: 'r.status',
    refColumn: null,
    refExpression: "COALESCE(r.report_no || ' - Action ' || (SELECT COUNT(*)::text FROM eight_d_corrective_actions a2 WHERE a2.report_id = a.report_id AND a2.deleted_at IS NULL AND (a2.created_at < a.created_at OR (a2.created_at = a.created_at AND a2.id <= a.id))), 'Corrective Action')",
    openStatuses: ['draft', 'in_progress', 'pending_verification'],
    closedStatuses: ['closed'],
    dueFields: [{ column: 'target_date', label: 'Action Target Date' }],
    startFields: [{ column: 'created_at', label: 'Created At' }],
    defaultDueField: 'target_date',
    defaultStartField: 'created_at',
    link: '/dashboard/quality/eight-d-report',
    permissionSlug: 'QUALITY_NCR_VIEW',
    roleHint: 'qa-inspector',
  },
  {
    key: 'quality.preventive_action',
    module: 'Quality',
    label: 'Preventive Action',
    from: 'preventive_actions p LEFT JOIN non_conformance_reports n ON n.id = p.ncr_id LEFT JOIN customer_complaints c ON c.id = p.complaint_id',
    prefix: 'p.',
    idColumn: 'p.id',
    plantColumn: 'p.plant_id',
    deletedColumn: 'p.deleted_at',
    statusColumn: 'p.status',
    refColumn: null,
    refExpression: "COALESCE(n.nc_number || ' - Preventive Action', c.complaint_number || ' - Preventive Action', 'Preventive Action')",
    openStatuses: ['pending'],
    closedStatuses: ['done'],
    dueFields: [{ column: 'target_date', label: 'Target Date' }],
    startFields: [{ column: 'created_at', label: 'Created At' }],
    defaultDueField: 'target_date',
    defaultStartField: 'created_at',
    link: '/dashboard/quality/non-conformance',
    permissionSlug: 'QUALITY_NCR_VIEW',
    roleHint: 'qa-inspector',
  },
  {
    key: 'training.training_assignment',
    module: 'Training',
    label: 'Training Assignment',
    from: 'training_assignments',
    prefix: '',
    idColumn: 'id',
    plantColumn: 'plant_id',
    deletedColumn: 'deleted_at',
    statusColumn: 'status',
    refColumn: 'assignment_id',
    openStatuses: ['pending', 'in_progress', 'overdue'],
    closedStatuses: ['completed', 'cancelled'],
    dueFields: [{ column: 'due_date', label: 'Due Date' }],
    startFields: [{ column: 'created_at', label: 'Created At' }],
    defaultDueField: 'due_date',
    defaultStartField: 'created_at',
    link: '/dashboard/training/assignments',
    permissionSlug: 'TRAINING_ASSIGNMENT_VIEW',
    roleHint: 'program-manager',
    assigneeColumn: 'user_id',
  },
  {
    key: 'engineering.ecn_action',
    module: 'Engineering',
    label: 'ECN Action',
    from: 'engineering_change_actions a LEFT JOIN engineering_change_notes e ON e.id::text = a.ecn_id::text',
    prefix: 'a.',
    idColumn: 'a.id',
    plantColumn: 'a.plant_id',
    deletedColumn: 'a.deleted_at',
    statusColumn: 'a.status',
    refColumn: null,
    refExpression: "COALESCE(e.ecn_no, 'ECN Action')",
    openStatuses: ['Pending', 'In Progress'],
    closedStatuses: ['Completed', 'Cancelled'],
    dueFields: [{ column: 'target_date', label: 'Target Date' }],
    startFields: [{ column: 'created_at', label: 'Created At' }],
    defaultDueField: 'target_date',
    defaultStartField: 'created_at',
    link: '/dashboard/engineering/engineering-change-note-review',
    permissionSlug: 'ENGINEERING_ECN_VIEW',
    roleHint: 'chief-engineer',
  },
]

const sourceByKey = new Map(sources.map((s) => [s.key, s]))

function getSource(key) {
  return sourceByKey.get(key) || null
}

function sourceOptions() {
  return sources.map((s) => ({
    key: s.key,
    module: s.module,
    label: s.label,
    openStatuses: s.openStatuses,
    closedStatuses: s.closedStatuses,
    dueFields: s.dueFields,
    startFields: s.startFields,
    defaultDueField: s.defaultDueField,
    defaultStartField: s.defaultStartField,
    link: s.link,
    permissionSlug: s.permissionSlug,
    roleHint: s.roleHint,
    supportsAssignee: Boolean(s.assigneeColumn),
  }))
}

function assertField(source, field, kind) {
  const allowed = (kind === 'due' ? source.dueFields : source.startFields).map((f) => f.column)
  if (!allowed.includes(field)) {
    throw new Error(`Invalid ${kind} field "${field}" for ${source.key}`)
  }
}

function column(source, name) {
  return `${source.prefix}${name}`
}

async function fetchCandidates(source, rule, windowStart, windowEnd, { limit = 2000, offset = 0 } = {}) {
  const dueField = rule.dueField || source.defaultDueField
  const startField = rule.startField || source.defaultStartField
  const params = {
    windowStart,
    windowEnd,
    limit: Math.max(1, Math.min(5000, Number(limit) || 2000)),
    offset: Math.max(0, Number(offset) || 0),
  }
  const conditions = [`${source.deletedColumn} IS NULL`]

  if (source.statusColumn) {
    if (Array.isArray(rule.openStatuses) && rule.openStatuses.length > 0) {
      conditions.push(`(${source.statusColumn} IS NULL OR ${source.statusColumn}::text IN (:openStatuses))`)
      params.openStatuses = rule.openStatuses
    } else if (Array.isArray(rule.closedStatuses) && rule.closedStatuses.length > 0) {
      conditions.push(`(${source.statusColumn} IS NULL OR ${source.statusColumn}::text NOT IN (:closedStatuses))`)
      params.closedStatuses = rule.closedStatuses
    }
  }
  if (rule.plantId) {
    conditions.push(`${source.plantColumn} = :plantId`)
    params.plantId = rule.plantId
  }

  if (rule.dueField) {
    assertField(source, dueField, 'due')
    conditions.push(`${column(source, dueField)}::date BETWEEN :windowStart::date AND :windowEnd::date`)
  } else {
    assertField(source, startField, 'start')
    conditions.push(`${column(source, startField)}::date BETWEEN :windowStart::date AND :windowEnd::date`)
  }

  const refExpression = source.refExpression || column(source, source.refColumn)
  const dueExpression = source.dueFields.some((f) => f.column === dueField)
    ? column(source, dueField)
    : 'NULL'
  const startExpression = source.startFields.some((f) => f.column === startField)
    ? column(source, startField)
    : 'NULL'
  const assigneeExpression = source.assigneeColumn ? column(source, source.assigneeColumn) : 'NULL'

  const sql = `SELECT ${source.idColumn} AS id,
                      ${source.plantColumn} AS "plantId",
                      ${source.statusColumn || 'NULL'} AS status,
                      ${refExpression} AS ref,
                      ${dueExpression} AS "dueRaw",
                      ${startExpression} AS "startRaw",
                      ${assigneeExpression} AS "assigneeId"
               FROM ${source.from}
               WHERE ${conditions.join(' AND ')}
               ORDER BY ${dueExpression === 'NULL' ? startExpression : dueExpression} ASC, ${source.idColumn} ASC
               LIMIT :limit OFFSET :offset`

  const rows = await sequelize.query(sql, { replacements: params, type: QueryTypes.SELECT })
  return rows.map((row) => ({ ...row, id: String(row.id) }))
}

async function fetchRecordStates(source, rule, ids) {
  const uniqueIds = [...new Set(ids.filter(Boolean).map(String))]
  if (!uniqueIds.length) return new Map()
  const dueField = rule.dueField || source.defaultDueField
  const startField = rule.startField || source.defaultStartField
  const dueExpression = source.dueFields.some((f) => f.column === dueField)
    ? column(source, dueField)
    : 'NULL'
  const startExpression = source.startFields.some((f) => f.column === startField)
    ? column(source, startField)
    : 'NULL'
  const assigneeExpression = source.assigneeColumn ? column(source, source.assigneeColumn) : 'NULL'
  const refExpression = source.refExpression || column(source, source.refColumn)
  const rows = await sequelize.query(
    `SELECT ${source.idColumn} AS id,
            ${source.plantColumn} AS "plantId",
            ${source.statusColumn || 'NULL'} AS status,
            ${refExpression} AS ref,
            ${dueExpression} AS "dueRaw",
            ${startExpression} AS "startRaw",
            ${assigneeExpression} AS "assigneeId"
     FROM ${source.from}
     WHERE ${source.idColumn} IN (:ids)
       AND ${source.deletedColumn} IS NULL`,
    { replacements: { ids: uniqueIds }, type: QueryTypes.SELECT }
  )
  return new Map(rows.map((row) => [String(row.id), { ...row, id: String(row.id) }]))
}

module.exports = { sources, sourceOptions, getSource, fetchCandidates, fetchRecordStates }
