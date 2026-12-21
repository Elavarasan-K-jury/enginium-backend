'use strict'

const { baseDedupeKey, eventBaseKey, selectDedupeKey } = require('../dedupe')

const base = baseDedupeKey('rule-1', 'material.purchase_order', '42', 'before_7d', '2026-12-20')

test('baseDedupeKey includes rule, source, record, step and due date', () => {
  expect(base).toBe('rule-1:material.purchase_order:42:before_7d:2026-12-20')
})

test('eventBaseKey prefers stored metadata and strips legacy generation suffixes', () => {
  expect(eventBaseKey({ metadata: { baseDedupeKey: base } })).toBe(base)
  expect(eventBaseKey({ dedupeKey: `${base}:g2`, metadata: {} })).toBe(base)
})

test('an active event suppresses a duplicate', () => {
  expect(selectDedupeKey(base, [{ dedupeKey: base, status: 'sent', metadata: {} }])).toBeNull()
})

test('a dismissed event suppresses a duplicate', () => {
  expect(selectDedupeKey(base, [{ dedupeKey: base, status: 'dismissed', metadata: {} }])).toBeNull()
})

test('a resolved event allows a new generation', () => {
  const events = [{ dedupeKey: `${base}:g1`, status: 'resolved', metadata: { baseDedupeKey: base } }]
  expect(selectDedupeKey(base, events)).toBe(`${base}:g2`)
})

test('unrelated events are ignored', () => {
  const other = baseDedupeKey('rule-2', 'quality.ncr', '7', 'due_today', '2026-12-20')
  expect(selectDedupeKey(base, [{ dedupeKey: other, status: 'pending', metadata: {} }])).toBe(base)
})
