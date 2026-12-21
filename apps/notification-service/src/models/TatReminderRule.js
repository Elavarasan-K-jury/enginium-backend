const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class TatReminderRule extends Model {}

TatReminderRule.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    plantId: { type: DataTypes.UUID, allowNull: true, field: 'plant_id' },
    name: { type: DataTypes.STRING(200), allowNull: false },
    module: { type: DataTypes.STRING(100), allowNull: false },
    sourceKey: { type: DataTypes.STRING(100), allowNull: false, field: 'source_key' },
    description: { type: DataTypes.TEXT, allowNull: true },
    startField: { type: DataTypes.STRING(100), allowNull: true, field: 'start_field' },
    dueField: { type: DataTypes.STRING(100), allowNull: true, field: 'due_field' },
    durationValue: { type: DataTypes.INTEGER, allowNull: true, field: 'duration_value' },
    durationUnit: { type: DataTypes.STRING(20), allowNull: true, field: 'duration_unit' },
    openStatuses: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'open_statuses' },
    closedStatuses: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'closed_statuses' },
    reminderSteps: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'reminder_steps' },
    recipients: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    channels: { type: DataTypes.JSONB, allowNull: false, defaultValue: ['in_app'] },
    subjectTemplate: { type: DataTypes.STRING(500), allowNull: true, field: 'subject_template' },
    bodyTemplate: { type: DataTypes.TEXT, allowNull: true, field: 'body_template' },
    lookaheadDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 30, field: 'lookahead_days' },
    lookbackDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 90, field: 'lookback_days' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
  },
  {
    sequelize,
    tableName: 'tat_reminder_rules',
    paranoid: true,
    underscored: true,
    indexes: [
      { fields: ['source_key'] },
      { fields: ['plant_id'] },
      { fields: ['is_active'] },
    ],
  }
)

module.exports = TatReminderRule
