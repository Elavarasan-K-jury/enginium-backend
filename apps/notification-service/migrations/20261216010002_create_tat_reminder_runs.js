/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tat_reminder_runs', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      started_at: { type: Sequelize.DATE, allowNull: false },
      finished_at: { type: Sequelize.DATE, allowNull: true },
      status: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'running' },
      triggered_by: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'scheduler' },
      rules_evaluated: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      records_scanned: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      events_created: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      events_sent: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      events_failed: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      events_resolved: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      duration_ms: { type: Sequelize.INTEGER, allowNull: true },
      errors: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    })
    await queryInterface.addIndex('tat_reminder_runs', ['started_at'])
  },
  async down(queryInterface) {
    await queryInterface.dropTable('tat_reminder_runs')
  },
}
