const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class ShiftRotation extends Model {}

ShiftRotation.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    fromShiftId: { type: DataTypes.UUID, allowNull: false, field: 'from_shift_id' },
    toShiftId: { type: DataTypes.UUID, allowNull: false, field: 'to_shift_id' },
    fromDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'from_date' },
    toDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'to_date' },
    remarks: { type: DataTypes.STRING(500), allowNull: true },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    cancelledAt: { type: DataTypes.DATE, allowNull: true, field: 'cancelled_at' },
    cancelledBy: { type: DataTypes.UUID, allowNull: true, field: 'cancelled_by' },
  },
  { sequelize, tableName: 'shift_rotations', paranoid: false }
)

module.exports = ShiftRotation
