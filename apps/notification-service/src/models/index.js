const EmailConfig = require('./EmailConfig')
const NotificationPreference = require('./NotificationPreference')
const NotificationLog = require('./NotificationLog')
const Notification = require('./Notification')
const { NotificationSetting, SINGLETON_ID } = require('./NotificationSetting')
const TatReminderRule = require('./TatReminderRule')
const TatReminderEvent = require('./TatReminderEvent')
const TatReminderRun = require('./TatReminderRun')
const sequelize = require('../config/database')

NotificationPreference.hasMany(NotificationLog, { foreignKey: 'eventKey', sourceKey: 'eventKey', as: 'logs' })
TatReminderRule.hasMany(TatReminderEvent, { foreignKey: 'ruleId', as: 'events' })
TatReminderEvent.belongsTo(TatReminderRule, { foreignKey: 'ruleId', as: 'rule' })

module.exports = {
  EmailConfig,
  NotificationPreference,
  NotificationLog,
  Notification,
  NotificationSetting,
  TatReminderRule,
  TatReminderEvent,
  TatReminderRun,
  SINGLETON_ID,
  sequelize,
}
