const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class ShiftSwap extends Model {}

ShiftSwap.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    user1Id: { type: DataTypes.UUID, allowNull: false, field: 'user1_id' },
    user2Id: { type: DataTypes.UUID, allowNull: false, field: 'user2_id' },
    user1ShiftId: { type: DataTypes.UUID, allowNull: false, field: 'user1_shift_id' },
    user2ShiftId: { type: DataTypes.UUID, allowNull: false, field: 'user2_shift_id' },
    fromDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'from_date' },
    toDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'to_date' },
    reason: { type: DataTypes.STRING(500), allowNull: true },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    cancelledAt: { type: DataTypes.DATE, allowNull: true, field: 'cancelled_at' },
    cancelledBy: { type: DataTypes.UUID, allowNull: true, field: 'cancelled_by' },
  },
  { sequelize, tableName: 'shift_swaps', paranoid: false }
)

module.exports = ShiftSwap
