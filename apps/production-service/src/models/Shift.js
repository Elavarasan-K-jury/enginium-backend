const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class Shift extends Model {}

Shift.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    description: { type: DataTypes.STRING(500), allowNull: true },
    startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
    startTime: { type: DataTypes.STRING(5), allowNull: false, field: 'start_time' },
    endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
    endTime: { type: DataTypes.STRING(5), allowNull: false, field: 'end_time' },
    totalWorkingMinutes: { type: DataTypes.INTEGER, allowNull: false, field: 'total_working_minutes' },
    weeklyOffDays: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'weekly_off_days' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  },
  { sequelize, tableName: 'shifts', paranoid: true }
)

module.exports = Shift
