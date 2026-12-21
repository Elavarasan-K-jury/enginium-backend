'use strict'

const { TatReminderRule } = require('../models')
const { defaultRules } = require('./defaults')

async function seedDefaultRules() {
  const created = []
  for (const rule of defaultRules()) {
    const existing = await TatReminderRule.findOne({
      where: { sourceKey: rule.sourceKey, plantId: null },
      paranoid: false,
    })
    if (existing) continue
    const { seedKey, ...values } = rule
    const row = await TatReminderRule.create(values)
    created.push(row.sourceKey)
  }
  return created
}

module.exports = { seedDefaultRules }
