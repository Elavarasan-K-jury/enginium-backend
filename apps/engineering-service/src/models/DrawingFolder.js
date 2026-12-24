const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class DrawingFolder extends Model {}

DrawingFolder.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    plantId: { type: DataTypes.UUID, allowNull: false, field: 'plant_id' },
    name: { type: DataTypes.STRING(200), allowNull: false },
    parentId: { type: DataTypes.UUID, allowNull: true, field: 'parent_id' },
    createdBy: { type: DataTypes.STRING(100), allowNull: true, field: 'created_by' },
  },
  { sequelize, tableName: 'drawing_folders', paranoid: true }
)

module.exports = DrawingFolder
