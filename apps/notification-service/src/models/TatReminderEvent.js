const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class TatReminderEvent extends Model {}

TatReminderEvent.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    ruleId: { type: DataTypes.UUID, allowNull: false, field: 'rule_id' },
    module: { type: DataTypes.STRING(100), allowNull: false },
    sourceKey: { type: DataTypes.STRING(100), allowNull: false, field: 'source_key' },
    sourceRecordId: { type: DataTypes.STRING(100), allowNull: false, field: 'source_record_id' },
    plantId: { type: DataTypes.UUID, allowNull: true, field: 'plant_id' },
    recordLabel: { type: DataTypes.STRING(300), allowNull: true, field: 'record_label' },
    dueAt: { type: DataTypes.DATE, allowNull: false, field: 'due_at' },
    stepKey: { type: DataTypes.STRING(80), allowNull: false, field: 'step_key' },
    stepLabel: { type: DataTypes.STRING(120), allowNull: true, field: 'step_label' },
    severity: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'info' },
    title: { type: DataTypes.STRING(300), allowNull: false },
    body: { type: DataTypes.STRING(500), allowNull: true },
    link: { type: DataTypes.STRING(500), allowNull: true },
    status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'pending' },
    dedupeKey: { type: DataTypes.STRING(300), allowNull: false, field: 'dedupe_key' },
    channels: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    delivery: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' },
    lastError: { type: DataTypes.TEXT, allowNull: true, field: 'last_error' },
    acknowledgedBy: { type: DataTypes.UUID, allowNull: true, field: 'acknowledged_by' },
    acknowledgedAt: { type: DataTypes.DATE, allowNull: true, field: 'acknowledged_at' },
    dismissedBy: { type: DataTypes.UUID, allowNull: true, field: 'dismissed_by' },
    dismissedAt: { type: DataTypes.DATE, allowNull: true, field: 'dismissed_at' },
    dismissReason: { type: DataTypes.TEXT, allowNull: true, field: 'dismiss_reason' },
    resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' },
    resolutionReason: { type: DataTypes.STRING(200), allowNull: true, field: 'resolution_reason' },
    metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  },
  {
    sequelize,
    tableName: 'tat_reminder_events',
    paranoid: true,
    underscored: true,
    indexes: [
      { fields: ['status'] },
      { fields: ['module'] },
      { fields: ['rule_id'] },
      { fields: ['source_key', 'source_record_id'] },
      { fields: ['plant_id'] },
      { fields: ['due_at'] },
    ],
  }
)

module.exports = TatReminderEvent
