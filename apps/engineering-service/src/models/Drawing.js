const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class Drawing extends Model {}

Drawing.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    plantId: { type: DataTypes.UUID, allowNull: false, field: 'plant_id' },
    folderId: { type: DataTypes.UUID, allowNull: true, field: 'folder_id' },
    name: { type: DataTypes.STRING(200), allowNull: false },
    extension: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '' },
    fileKey: { type: DataTypes.STRING(500), allowNull: false, field: 'file_key' },
    url: { type: DataTypes.STRING(1000), allowNull: false },
    mimetype: { type: DataTypes.STRING(150), allowNull: true },
    size: { type: DataTypes.BIGINT, allowNull: true },
    drawingNo: { type: DataTypes.STRING(100), allowNull: true, field: 'drawing_no' },
    revision: { type: DataTypes.STRING(50), allowNull: true },
    uploadedBy: { type: DataTypes.STRING(100), allowNull: true, field: 'uploaded_by' },
  },
  { sequelize, tableName: 'drawings', paranoid: true }
)

module.exports = Drawing
