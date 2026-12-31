'use strict'

function value(input, fallback = '-') {
  if (input === null || input === undefined || input === '') return fallback
  return String(input)
}

function personName(data = {}) {
  return [data.firstName, data.lastName].filter(Boolean).join(' ').trim() || value(data.email, 'User')
}

const DESIGN_WORKFLOWS = [
  {
    prefix: 'design_input_report',
    topicPrefix: 'design.input_report',
    label: 'Design Input Report',
    numberKey: 'reportNo',
    link: '/dashboard/design-development/design-input-report',
  },
  {
    prefix: 'design_plan_review',
    topicPrefix: 'design.plan_review',
    label: 'Design Plan Review',
    numberKey: 'reviewNo',
    link: '/dashboard/design-development/plan-review',
  },
  {
    prefix: 'design_output_document',
    topicPrefix: 'design.output_document',
    label: 'Design Output Document',
    numberKey: 'documentNo',
    link: '/dashboard/design-development/output-document-list',
  },
]

function designReference(data, numberKey) {
  return value(data[numberKey], data.documentNo || data.reportNo || data.reviewNo || data.id, 'record')
}

function designContext(data = {}) {
  const product = [data.productNo, data.productName].filter(Boolean).join(' - ')
  return [
    data.projectName ? `Project: ${data.projectName}` : null,
    product ? `Product: ${product}` : null,
    data.documentTitle ? `Document: ${data.documentTitle}` : null,
  ].filter(Boolean).join('\n')
}

function designBody(data, actionLine) {
  return [actionLine, designContext(data)].filter(Boolean).join('\n')
}

function designEventDefinitions() {
  return DESIGN_WORKFLOWS.flatMap(({ prefix, topicPrefix, label, numberKey, link }) => {
    const reference = (data) => designReference(data, numberKey)
    return [
      {
        eventKey: `${prefix}_submitted`,
        label: `${label} Submitted`,
        category: 'Design',
        description: `When a ${label.toLowerCase()} is submitted for review`,
        topics: [`${topicPrefix}.submitted`],
        target: (d) => (d.permission ? { permissions: [d.permission] } : null),
        link: () => link,
        title: (d) => `${label} ${reference(d)} ${d.action === 'resubmitted' ? 'resubmitted' : 'submitted'} for review`,
        body: (d) => designBody(d, d.actorName ? `Submitted by: ${d.actorName}` : ''),
      },
      {
        eventKey: `${prefix}_reviewed`,
        label: `${label} Pending Approval`,
        category: 'Design',
        description: `When a ${label.toLowerCase()} review is accepted and approval is required`,
        topics: [`${topicPrefix}.reviewed`],
        target: (d) => (d.permission ? { permissions: [d.permission] } : null),
        link: () => link,
        title: (d) => `${label} ${reference(d)} pending approval`,
        body: (d) => designBody(d, d.actorName ? `Reviewed by: ${d.actorName}` : ''),
      },
      {
        eventKey: `${prefix}_approved`,
        label: `${label} Approved`,
        category: 'Design',
        description: `When a ${label.toLowerCase()} is approved`,
        topics: [`${topicPrefix}.approved`],
        target: (d) => (d.userId ? { userId: d.userId } : null),
        link: () => link,
        title: (d) => `${label} ${reference(d)} approved`,
        body: (d) => designBody(d, d.actorName ? `Approved by: ${d.actorName}` : ''),
      },
      {
        eventKey: `${prefix}_reopened`,
        label: `${label} Reopened`,
        category: 'Design',
        description: `When a ${label.toLowerCase()} is reopened for correction`,
        topics: [`${topicPrefix}.reopened`],
        target: (d) => (d.userId ? { userId: d.userId } : null),
        link: () => link,
        title: (d) => `${label} ${reference(d)} reopened for correction`,
        body: (d) => designBody(d, d.actorName ? `Reopened by: ${d.actorName}` : ''),
      },
    ]
  })
}

const DIRECT_EMAIL_EVENTS = [
  {
    eventKey: 'auth_otp',
    label: 'Login OTP',
    category: 'Auth',
    description: 'One-time password emails for login verification',
  },
  {
    eventKey: 'user_invite',
    label: 'User Invitation',
    category: 'Auth',
    description: 'Invitation emails containing temporary login credentials',
  },
  {
    eventKey: 'user_password_reset',
    label: 'Password Reset',
    category: 'Auth',
    description: 'Password reset emails containing a new temporary password',
  },
]

const HIGH_SIGNAL_EVENTS = [
  {
    eventKey: 'user_created',
    label: 'User Created',
    category: 'Auth',
    description: 'When a new user account is created',
    topics: ['auth.user.created'],
    targetRoles: ['system-admin'],
    link: () => '/dashboard/users',
    title: (d) => `New user created: ${personName(d)}`,
    body: (d) => `${value(d.email, 'No email supplied')} was added to the system.`,
  },
  {
    eventKey: 'quotation_sent',
    label: 'Quotation Sent',
    category: 'Sales',
    description: 'When a quotation is created and sent to a customer',
    topics: ['quotation.created'],
    targetRoles: ['program-manager'],
    link: () => '/dashboard/sales/quotation',
    title: (d) => `Quotation ${value(d.quotationReference)} sent to ${value(d.customerName)}`,
    body: (d) => `Customer: ${value(d.customerName)}\nPart: ${value(d.partNumberName)}\nQuantity: ${value(d.quantity)}\nPrice: ${value(d.price)}`,
  },
  {
    eventKey: 'customer_order_created',
    label: 'Customer Order Created',
    category: 'Sales',
    description: 'When a new customer order is received',
    topics: ['customer_order.created'],
    targetRoles: ['program-manager'],
    link: () => '/dashboard/sales/customer-order',
    title: (d) => `Customer order ${value(d.orderNumber)} created`,
    body: (d) => `Customer: ${value(d.customerName)}\nPart: ${value(d.partNumberName)}`,
  },
  {
    eventKey: 'work_order_created',
    label: 'Work Order Created',
    category: 'Sales',
    description: 'When a work order is created from a customer order',
    topics: ['work_order.created'],
    targetRoles: ['shop-floor-supervisor'],
    link: () => '/dashboard/sales/work-order',
    title: (d) => `Work order ${value(d.workOrderNumber)} created`,
    body: (d) => `Part: ${value(d.partNumberName)}\nQuantity: ${value(d.quantity)}`,
  },
  {
    eventKey: 'sale_invoice_created',
    label: 'Sale Invoice Created',
    category: 'Sales',
    description: 'When a sale invoice is generated',
    topics: ['sale_invoice.created'],
    targetRoles: ['program-manager'],
    link: () => '/dashboard/sales/sale-invoice',
    title: (d) => `Sale invoice ${value(d.invoiceNumber)} created`,
    body: (d) => `Customer: ${value(d.customerName)}\nAmount: ${value(d.totalAmount)}`,
  },
  {
    eventKey: 'purchase_order_approved',
    label: 'Purchase Order Approved',
    category: 'Material',
    description: 'When a purchase order is approved',
    topics: ['purchase_order.approved'],
    targetRoles: ['procurement-officer'],
    link: () => '/dashboard/material-management/purchase-orders',
    title: (d) => `Purchase order ${value(d.poNumber)} approved`,
    body: (d) => `Supplier: ${value(d.supplierName)}`,
  },
  {
    eventKey: 'material_inward',
    label: 'Material Inward Received',
    category: 'Material',
    description: 'When material is received and incoming inspection is pending',
    topics: [],
    targetRoles: ['qa-inspector'],
    link: () => '/dashboard/quality/incoming-inspection',
    title: (d) => `Material inward received: ${value(d.orderNumber, d.partNumber)}`,
    body: (d) => `Incoming inspection is pending for PO ${value(d.orderNumber)}.`,
  },
  {
    eventKey: 'stock_shortage_opened',
    label: 'Stock Shortage Opened',
    category: 'Material',
    description: 'When a stock shortage requires procurement',
    topics: [],
    targetRoles: ['procurement-officer'],
    link: () => '/dashboard/material-management/shortage-stock',
    title: (d) => `Stock shortage: ${value(d.partNumber)}`,
    body: (d) => `A stock shortage was raised for part ${value(d.partNumber)}.`,
  },
  {
    eventKey: 'stock_shortage_closed',
    label: 'Stock Shortage Closed',
    category: 'Material',
    description: 'When a stock shortage is closed after stock is available',
    topics: [],
    targetRoles: ['procurement-officer'],
    link: () => '/dashboard/material-management/shortage-stock',
    title: (d) => `Stock shortage closed: ${value(d.partNumber)}`,
    body: (d) => `The stock shortage for ${value(d.partNumber)} has been closed.`,
  },
  {
    eventKey: 'ecn_created',
    label: 'ECN Created',
    category: 'Engineering',
    description: 'When an Engineering Change Note is raised',
    topics: ['ecn.created'],
    targetRoles: ['chief-engineer'],
    link: () => '/dashboard/engineering/engineering-change-note',
    title: (d) => `ECN ${value(d.ecnNumber)} created`,
    body: (d) => `${value(d.title)}\nProduct: ${value(d.productNo)}`,
  },
  {
    eventKey: 'ecn_approved',
    label: 'ECN Approved',
    category: 'Engineering',
    description: 'When an Engineering Change Note is approved',
    topics: ['ecn.approved'],
    targetRoles: ['chief-engineer'],
    link: () => '/dashboard/engineering/engineering-change-note-review',
    title: (d) => `ECN ${value(d.ecnNumber)} approved`,
    body: (d) => `${value(d.title)}\nApproved by: ${value(d.approvedBy)}`,
  },
  {
    eventKey: 'ecn_action_assigned',
    label: 'ECN Action Assigned',
    category: 'Engineering',
    description: 'When an ECN action is assigned to a user',
    topics: [],
    targetRoles: ['chief-engineer'],
    link: () => '/dashboard/engineering/engineering-change-note-review',
    title: (d) => `ECN ${value(d.ecnNo)} action assigned`,
    body: () => 'You have been assigned one or more ECN actions.',
  },
  {
    eventKey: 'ecn_submitted',
    label: 'ECN Submitted',
    category: 'Engineering',
    description: 'When an Engineering Change Note is submitted for approval',
    topics: ['ecn.submitted'],
    target: () => ({ permissions: ['ECN_APPROVE'] }),
    link: () => '/dashboard/engineering/engineering-change-note-review',
    title: (d) => `ECN ${value(d.ecnNumber)} submitted for approval`,
    body: (d) => `${value(d.title)}\nSubmitted by: ${value(d.submittedBy)}`,
  },
  {
    eventKey: 'ecn_rejected',
    label: 'ECN Rejected',
    category: 'Engineering',
    description: 'When an Engineering Change Note is rejected',
    topics: ['ecn.rejected'],
    targetRoles: ['chief-engineer'],
    link: () => '/dashboard/engineering/engineering-change-note',
    title: (d) => `ECN ${value(d.ecnNumber)} rejected`,
    body: (d) => `${value(d.title)}\nReason: ${value(d.reason)}`,
  },
  {
    eventKey: 'ecn_action_completed',
    label: 'ECN Action Completed',
    category: 'Engineering',
    description: 'When an ECN action is completed',
    topics: ['ecn.action.completed'],
    targetRoles: ['chief-engineer'],
    link: () => '/dashboard/engineering/engineering-change-note-review',
    title: (d) => `ECN ${value(d.ecnNo)} action completed`,
    body: (d) => `Action: ${value(d.action)}\nCompleted by: ${value(d.completedBy)}`,
  },
  {
    eventKey: 'product_revision_activated',
    label: 'Product Revision Activated',
    category: 'Engineering',
    description: 'When a new product revision becomes active',
    topics: [],
    targetRoles: ['qa-inspector'],
    link: () => '/dashboard/engineering/product-detail',
    title: (d) => `Product revision activated: ${value(d.productNo)} Rev ${value(d.revision)}`,
    body: (d) => `Product ${value(d.productNo)} revision ${value(d.revision)} is now active.`,
  },
  {
    eventKey: 'route_card_created',
    label: 'Route Card Created',
    category: 'Production',
    description: 'When a route card is created for a batch',
    topics: ['route_card.created'],
    targetRoles: ['shop-floor-supervisor'],
    link: () => '/dashboard/production/route-card',
    title: (d) => `Route card ${value(d.routeCardNumber)} created`,
    body: (d) => `Product: ${value(d.productName)}`,
  },
  {
    eventKey: 'planned_maintenance_created',
    label: 'Planned Maintenance Created',
    category: 'Maintenance',
    description: 'When a planned maintenance schedule is created',
    topics: ['planned_maintenance.created'],
    targetRoles: ['shop-floor-supervisor'],
    link: () => '/dashboard/maintenance/planned-maintenance',
    title: (d) => `Planned maintenance ${value(d.pmNumber)} created`,
    body: (d) => `Machine: ${value(d.machineName)}\nFrequency: ${value(d.frequency)}`,
  },
  {
    eventKey: 'ncr_created',
    label: 'NCR Created',
    category: 'Quality',
    description: 'When a Non-Conformance Report is raised',
    topics: ['quality.ncr.created'],
    targetRoles: ['qa-inspector'],
    link: () => '/dashboard/quality/non-conformance',
    title: (d) => `NCR ${value(d.ncNumber, d.ncrNumber)} created`,
    body: (d) => `Source: ${value(d.source)}\nPart: ${value(d.partNumber)}\nSeverity: ${value(d.severity)}`,
  },
  {
    eventKey: 'eight_d_created',
    label: '8D Report Created',
    category: 'Quality',
    description: 'When an 8D report is created for defect resolution',
    topics: ['quality.8d.created'],
    targetRoles: ['qa-inspector'],
    link: () => '/dashboard/quality/eight-d-report',
    title: (d) => `8D report ${value(d.reportNo)} created`,
    body: (d) => `Product: ${value(d.productNumber)}`,
  },
  {
    eventKey: 'fai_submitted',
    label: 'FAI Submitted',
    category: 'Quality',
    description: 'When a First Article Inspection report is submitted',
    topics: ['quality.fai.created'],
    targetRoles: ['qa-inspector'],
    link: () => '/dashboard/quality/fai-report',
    title: (d) => `FAI report ${value(d.faiNo)} submitted`,
    body: (d) => `Product: ${value(d.productNumber)}`,
  },
  {
    eventKey: 'calibration_due',
    label: 'Calibration Due',
    category: 'Quality',
    description: 'When an instrument calibration is due',
    topics: ['calibration.due'],
    targetRoles: ['qa-inspector'],
    link: () => '/dashboard/quality/calibration-plan',
    title: (d) => `Calibration due: ${value(d.instrumentName)}`,
    body: (d) => `Due date: ${value(d.nextDueDate)}`,
  },
  {
    eventKey: 'customer_complaint_created',
    label: 'Customer Complaint',
    category: 'Quality',
    description: 'When a customer complaint is raised',
    topics: ['quality.customer_complaint.created'],
    targetRoles: ['qa-inspector'],
    link: () => '/dashboard/quality/customer-complaint',
    title: (d) => `Customer complaint ${value(d.complaintNumber)} raised`,
    body: (d) => `Customer: ${value(d.customerName)}\nProduct: ${value(d.productName)}\nSeverity: ${value(d.severity)}`,
  },

  {
    eventKey: 'training_assigned',
    label: 'Training Assigned',
    category: 'Training',
    description: 'When training is assigned to an employee',
    topics: ['training.assigned'],
    target: (d) => (d.userId ? { userId: d.userId } : null),
    link: () => '/dashboard/training/my-trainings',
    title: (d) => `Training assigned${d.planName ? `: ${d.planName}` : ''}`,
    body: (d) => `Assignment: ${value(d.assignmentId2, d.assignmentId)}${d.dueDate ? `\nDue: ${d.dueDate}` : ''}`,
  },
  ...designEventDefinitions(),
]

const byKey = new Map(HIGH_SIGNAL_EVENTS.map((event) => [event.eventKey, event]))
const byTopic = new Map()
for (const event of HIGH_SIGNAL_EVENTS) {
  for (const topic of event.topics || []) byTopic.set(topic, event)
}

function getDefinitionByKey(eventKey) {
  return byKey.get(eventKey) || null
}

function getDefinitionByTopic(topic) {
  return byTopic.get(topic) || null
}

function isHighSignal(eventKey) {
  return byKey.has(eventKey)
}

function preferenceDefaults() {
  return [...HIGH_SIGNAL_EVENTS, ...DIRECT_EMAIL_EVENTS].map((event) => ({
    eventKey: event.eventKey,
    label: event.label,
    category: event.category,
    description: event.description,
    isEnabled: true,
    recipients: [],
    ccRecipients: [],
  }))
}

function buildFromTopic(topic, data = {}) {
  const definition = getDefinitionByTopic(topic)
  if (!definition) return null
  return buildPayload(definition, data)
}

function buildPayload(definition, data = {}) {
  if (!definition) return null
  const target = definition.target
    ? definition.target(data)
    : (definition.targetRoles?.length ? { roles: definition.targetRoles } : null)
  return {
    eventKey: definition.eventKey,
    title: definition.title(data),
    body: definition.body ? definition.body(data) : '',
    link: definition.link ? definition.link(data) : null,
    data,
    target: target || undefined,
    channels: ['in_app', 'email'],
  }
}

function buildPayloadFromEventKey(eventKey, data = {}) {
  const definition = getDefinitionByKey(eventKey)
  if (!definition) return null
  return buildPayload(definition, data)
}

module.exports = {
  HIGH_SIGNAL_EVENTS,
  DIRECT_EMAIL_EVENTS,
  NOTIFICATION_TOPICS: [...byTopic.keys()],
  getDefinitionByKey,
  getDefinitionByTopic,
  isHighSignal,
  preferenceDefaults,
  buildFromTopic,
  buildPayload,
  buildPayloadFromEventKey,
}
