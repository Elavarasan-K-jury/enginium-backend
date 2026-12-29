const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class Holiday extends Model {}

Holiday.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    name: { type: DataTypes.STRING(150), allowNull: false },
    date: { type: DataTypes.DATEONLY, allowNull: false },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
  },
  { sequelize, tableName: 'holidays', paranoid: false }
)

module.exports = Holiday
