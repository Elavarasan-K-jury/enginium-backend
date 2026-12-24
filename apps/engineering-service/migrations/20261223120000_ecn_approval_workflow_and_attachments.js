'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    const ecnCols = await queryInterface.describeTable('engineering_change_notes')
    if (!ecnCols.submitted_at) await queryInterface.addColumn('engineering_change_notes', 'submitted_at', { type: Sequelize.DATE, allowNull: true })
    if (!ecnCols.submitted_by) await queryInterface.addColumn('engineering_change_notes', 'submitted_by', { type: Sequelize.STRING(500), allowNull: true })
    if (!ecnCols.rejection_reason) await queryInterface.addColumn('engineering_change_notes', 'rejection_reason', { type: Sequelize.TEXT, allowNull: true })
    if (!ecnCols.attachments) await queryInterface.addColumn('engineering_change_notes', 'attachments', { type: Sequelize.JSON, allowNull: true })

    const actionCols = await queryInterface.describeTable('engineering_change_actions')
    if (!actionCols.attachments) await queryInterface.addColumn('engineering_change_actions', 'attachments', { type: Sequelize.JSON, allowNull: true })

    let approvalsTable
    try { approvalsTable = await queryInterface.describeTable('ecn_approvals') } catch { approvalsTable = null }
    if (!approvalsTable) {
      await queryInterface.createTable('ecn_approvals', {
        id: { type: Sequelize.UUID, primaryKey: true },
        plant_id: { type: Sequelize.UUID, allowNull: false },
        ecn_id: { type: Sequelize.UUID, allowNull: false },
        actor: { type: Sequelize.STRING(500), allowNull: true },
        action: { type: Sequelize.STRING(50), allowNull: false },
        comment: { type: Sequelize.TEXT, allowNull: true },
        attachments: { type: Sequelize.JSON, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
        deleted_at: { type: Sequelize.DATE, allowNull: true },
      })
    }

    // One-time data migration: legacy "Pending" now maps to "Submitted".
    await queryInterface.bulkUpdate('engineering_change_notes', { approval_status: 'Submitted' }, { approval_status: 'Pending' })
  },

  async down(queryInterface) {
    await queryInterface.bulkUpdate('engineering_change_notes', { approval_status: 'Pending' }, { approval_status: 'Submitted' })

    const ecnCols = await queryInterface.describeTable('engineering_change_notes')
    if (ecnCols.submitted_at) await queryInterface.removeColumn('engineering_change_notes', 'submitted_at')
    if (ecnCols.submitted_by) await queryInterface.removeColumn('engineering_change_notes', 'submitted_by')
    if (ecnCols.rejection_reason) await queryInterface.removeColumn('engineering_change_notes', 'rejection_reason')
    if (ecnCols.attachments) await queryInterface.removeColumn('engineering_change_notes', 'attachments')

    const actionCols = await queryInterface.describeTable('engineering_change_actions')
    if (actionCols.attachments) await queryInterface.removeColumn('engineering_change_actions', 'attachments')

    let approvalsTable
    try { approvalsTable = await queryInterface.describeTable('ecn_approvals') } catch { approvalsTable = null }
    if (approvalsTable) await queryInterface.dropTable('ecn_approvals')
  },
}
