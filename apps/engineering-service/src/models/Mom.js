const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')
const { encryptFields } = require('@aerospace/shared-utils')

class Mom extends Model {}

Mom.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    plantId: { type: DataTypes.UUID, allowNull: false, field: 'plant_id' },
    ecnId: { type: DataTypes.UUID, allowNull: false, field: 'ecn_id' },
    momNo: { type: DataTypes.STRING(100), allowNull: false, field: 'mom_no' },
    title: { type: DataTypes.STRING(500), allowNull: true, field: 'title' },
    date: { type: DataTypes.DATEONLY, allowNull: true, field: 'date' },
    location: { type: DataTypes.STRING(200), allowNull: true, field: 'location' },
    chairperson: { type: DataTypes.STRING(500), allowNull: true, field: 'chairperson' },
    agenda: { type: DataTypes.TEXT, allowNull: true, field: 'agenda' },
    minutes: { type: DataTypes.TEXT, allowNull: true, field: 'minutes' },
    attachments: { type: DataTypes.JSON, allowNull: true, field: 'attachments' },
  },
  { sequelize, tableName: 'moms', paranoid: true }
)

encryptFields(Mom, ['title', 'agenda', 'minutes', 'chairperson'])

module.exports = Mom
