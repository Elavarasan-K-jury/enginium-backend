const { getSource, sources } = require('../sources')

describe('TAT source record labels', () => {
  test('never uses raw record ids as reference labels', () => {
    for (const source of sources) {
      const expression = source.refExpression || source.refColumn || ''
      expect(expression).not.toMatch(/(?:^|[^\w])[a-z]?\.?id::text\b/i)
    }
  })

  test('uses parent business references for quality action alerts', () => {
    const capa = getSource('quality.capa')
    expect(capa.from).toContain('non_conformance_reports')
    expect(capa.refExpression).toContain('nc_number')

    const preventive = getSource('quality.preventive_action')
    expect(preventive.from).toContain('non_conformance_reports')
    expect(preventive.from).toContain('customer_complaints')
    expect(preventive.refExpression).toContain('nc_number')
    expect(preventive.refExpression).toContain('complaint_number')

    const action = getSource('quality.eight_d_action')
    expect(action.refExpression).toContain('report_no')
    expect(action.refExpression).not.toContain('a.id::text')
  })
})
