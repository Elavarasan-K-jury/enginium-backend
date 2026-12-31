'use strict'

const {
  HIGH_SIGNAL_EVENTS,
  DIRECT_EMAIL_EVENTS,
  NOTIFICATION_TOPICS,
  preferenceDefaults,
  buildFromTopic,
  buildPayloadFromEventKey,
} = require('../catalog')

describe('notification event catalog', () => {
  test('has unique event keys and topics', () => {
    const keys = HIGH_SIGNAL_EVENTS.map((event) => event.eventKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set(NOTIFICATION_TOPICS).size).toBe(NOTIFICATION_TOPICS.length)
  })

  test('every event has a preference label/category and usable title', () => {
    for (const event of HIGH_SIGNAL_EVENTS) {
      expect(event.label).toBeTruthy()
      expect(event.category).toBeTruthy()
      expect(typeof event.title).toBe('function')
      expect(event.title({})).toBeTruthy()
    }
  })

  test('builds a quality notification for a Kafka topic', () => {
    const payload = buildFromTopic('quality.ncr.created', {
      ncNumber: 'NCR-1001',
      source: 'Incoming',
      partNumber: 'P-1',
      severity: 'Major',
    })
    expect(payload).toMatchObject({
      eventKey: 'ncr_created',
      title: 'NCR NCR-1001 created',
      link: '/dashboard/quality/non-conformance',
    })
    expect(payload.channels).toEqual(['in_app', 'email'])
  })

  test('training notifications target the assigned user', () => {
    const payload = buildPayloadFromEventKey('training_assigned', {
      userId: 'user-1',
      assignmentId2: 'TRN-1',
      planName: 'Safety',
    })
    expect(payload.target).toEqual({ userId: 'user-1' })
    expect(payload.title).toContain('Safety')
  })

  test('design workflow events target permissions and the preparer', () => {
    const submitted = buildPayloadFromEventKey('design_input_report_submitted', {
      reportNo: 'DIR-1',
      projectName: 'Project A',
      actorName: 'Preparer',
      permission: 'DESIGN_INPUT_REPORT_REVIEW',
    })
    expect(submitted.target).toEqual({ permissions: ['DESIGN_INPUT_REPORT_REVIEW'] })
    expect(submitted.title).toBe('Design Input Report DIR-1 submitted for review')
    expect(submitted.link).toBe('/dashboard/design-development/design-input-report')

    const approved = buildPayloadFromEventKey('design_output_document_approved', {
      documentNo: 'DOC-1',
      documentTitle: 'Drawing Package',
      userId: 'user-1',
    })
    expect(approved.target).toEqual({ userId: 'user-1' })
    expect(approved.title).toBe('Design Output Document DOC-1 approved')
    expect(approved.link).toBe('/dashboard/design-development/output-document-list')

    const workflowKeys = HIGH_SIGNAL_EVENTS
      .map((event) => event.eventKey)
      .filter((key) => key.startsWith('design_'))
    expect(workflowKeys).toHaveLength(12)
  })

  test('preference defaults cover exactly the high-signal and direct email keys', () => {
    const defaults = preferenceDefaults()
    expect(defaults.map((pref) => pref.eventKey).sort()).toEqual(
      [...HIGH_SIGNAL_EVENTS, ...DIRECT_EMAIL_EVENTS].map((event) => event.eventKey).sort()
    )
  })

  test('direct email keys include OTP, invite, and password reset events', () => {
    expect(DIRECT_EMAIL_EVENTS.map((event) => event.eventKey).sort()).toEqual([
      'auth_otp',
      'user_invite',
      'user_password_reset',
    ])
  })
})
