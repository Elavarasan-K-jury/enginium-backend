const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class NotificationLog extends Model {}

NotificationLog.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    eventKey: { type: DataTypes.STRING(100), allowNull: false, field: 'event_key' },
    source: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'event' },
    subject: { type: DataTypes.STRING(500), allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: true },
    link: { type: DataTypes.STRING(500), allowNull: true },
    data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'data' },
    recipients: { type: DataTypes.JSONB, defaultValue: [], field: 'recipients' },
    ccRecipients: { type: DataTypes.JSONB, defaultValue: [], field: 'cc_recipients' },
    status: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'pending' },
    error: { type: DataTypes.TEXT, allowNull: true },
    messageId: { type: DataTypes.STRING(500), allowNull: true, field: 'message_id' },
    resentFromId: { type: DataTypes.UUID, allowNull: true, field: 'resent_from_id' },
    sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' },
  },
  { sequelize, tableName: 'notification_logs', paranoid: true }
)

module.exports = NotificationLog
