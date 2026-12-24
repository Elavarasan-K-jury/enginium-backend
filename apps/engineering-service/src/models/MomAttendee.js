const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')
const { encryptFields } = require('@aerospace/shared-utils')

class MomAttendee extends Model {}

MomAttendee.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    plantId: { type: DataTypes.UUID, allowNull: false, field: 'plant_id' },
    momId: { type: DataTypes.UUID, allowNull: false, field: 'mom_id' },
    userId: { type: DataTypes.STRING(100), allowNull: false, field: 'user_id' },
    name: { type: DataTypes.STRING(500), allowNull: true, field: 'name' },
    role: { type: DataTypes.STRING(500), allowNull: true, field: 'role' },
    status: { type: DataTypes.STRING(50), defaultValue: 'Pending', field: 'status' },
    attestedAt: { type: DataTypes.DATE, allowNull: true, field: 'attested_at' },
    comment: { type: DataTypes.TEXT, allowNull: true, field: 'comment' },
  },
  { sequelize, tableName: 'mom_attendees', paranoid: true }
)

encryptFields(MomAttendee, ['name', 'comment'])

module.exports = MomAttendee
