'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    let moms
    try { moms = await queryInterface.describeTable('moms') } catch { moms = null }
    if (!moms) {
      await queryInterface.createTable('moms', {
        id: { type: Sequelize.UUID, primaryKey: true },
        plant_id: { type: Sequelize.UUID, allowNull: false },
        ecn_id: { type: Sequelize.UUID, allowNull: false },
        mom_no: { type: Sequelize.STRING(100), allowNull: false },
        title: { type: Sequelize.STRING(500), allowNull: true },
        date: { type: Sequelize.DATEONLY, allowNull: true },
        location: { type: Sequelize.STRING(200), allowNull: true },
        chairperson: { type: Sequelize.STRING(500), allowNull: true },
        agenda: { type: Sequelize.TEXT, allowNull: true },
        minutes: { type: Sequelize.TEXT, allowNull: true },
        attachments: { type: Sequelize.JSON, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
        deleted_at: { type: Sequelize.DATE, allowNull: true },
      })
    }

    let attendees
    try { attendees = await queryInterface.describeTable('mom_attendees') } catch { attendees = null }
    if (!attendees) {
      await queryInterface.createTable('mom_attendees', {
        id: { type: Sequelize.UUID, primaryKey: true },
        plant_id: { type: Sequelize.UUID, allowNull: false },
        mom_id: { type: Sequelize.UUID, allowNull: false },
        user_id: { type: Sequelize.STRING(100), allowNull: false },
        name: { type: Sequelize.STRING(500), allowNull: true },
        role: { type: Sequelize.STRING(500), allowNull: true },
        status: { type: Sequelize.STRING(50), allowNull: false, defaultValue: 'Pending' },
        attested_at: { type: Sequelize.DATE, allowNull: true },
        comment: { type: Sequelize.TEXT, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
        deleted_at: { type: Sequelize.DATE, allowNull: true },
      })
    }
  },

  async down(queryInterface) {
    let attendees
    try { attendees = await queryInterface.describeTable('mom_attendees') } catch { attendees = null }
    if (attendees) await queryInterface.dropTable('mom_attendees')

    let moms
    try { moms = await queryInterface.describeTable('moms') } catch { moms = null }
    if (moms) await queryInterface.dropTable('moms')
  },
}
