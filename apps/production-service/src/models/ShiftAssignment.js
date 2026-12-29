const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class ShiftAssignment extends Model {}

ShiftAssignment.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
    shiftId: { type: DataTypes.UUID, allowNull: false, field: 'shift_id' },
    effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  },
  { sequelize, tableName: 'shift_assignments', paranoid: true }
)

module.exports = ShiftAssignment
