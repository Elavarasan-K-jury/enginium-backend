const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')
const { encryptFields } = require('@aerospace/shared-utils')

class EcnApproval extends Model {}

EcnApproval.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    plantId: { type: DataTypes.UUID, allowNull: false, field: 'plant_id' },
    ecnId: { type: DataTypes.UUID, allowNull: false, field: 'ecn_id' },
    actor: { type: DataTypes.STRING(500), allowNull: true, field: 'actor' },
    action: { type: DataTypes.STRING(50), allowNull: false, field: 'action' },
    comment: { type: DataTypes.TEXT, allowNull: true, field: 'comment' },
    attachments: { type: DataTypes.JSON, allowNull: true, field: 'attachments' },
  },
  { sequelize, tableName: 'ecn_approvals', paranoid: true }
)

encryptFields(EcnApproval, ['actor', 'comment'])

module.exports = EcnApproval
