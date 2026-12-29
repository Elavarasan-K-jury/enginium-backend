const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class ShiftRotationEmployee extends Model {}

ShiftRotationEmployee.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    rotationId: { type: DataTypes.UUID, allowNull: false, field: 'rotation_id' },
    userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  },
  { sequelize, tableName: 'shift_rotation_employees', paranoid: false }
)

module.exports = ShiftRotationEmployee
