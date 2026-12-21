const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class TatReminderRun extends Model {}

TatReminderRun.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    startedAt: { type: DataTypes.DATE, allowNull: false, field: 'started_at' },
    finishedAt: { type: DataTypes.DATE, allowNull: true, field: 'finished_at' },
    status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'running' },
    triggeredBy: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'scheduler', field: 'triggered_by' },
    rulesEvaluated: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'rules_evaluated' },
    recordsScanned: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'records_scanned' },
    eventsCreated: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'events_created' },
    eventsSent: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'events_sent' },
    eventsFailed: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'events_failed' },
    eventsResolved: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'events_resolved' },
    durationMs: { type: DataTypes.INTEGER, allowNull: true, field: 'duration_ms' },
    errors: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  },
  {
    sequelize,
    tableName: 'tat_reminder_runs',
    underscored: true,
    indexes: [{ fields: ['started_at'] }],
  }
)

module.exports = TatReminderRun
