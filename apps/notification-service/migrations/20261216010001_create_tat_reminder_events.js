/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tat_reminder_events', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      rule_id: { type: Sequelize.UUID, allowNull: false },
      module: { type: Sequelize.STRING(100), allowNull: false },
      source_key: { type: Sequelize.STRING(100), allowNull: false },
      source_record_id: { type: Sequelize.STRING(100), allowNull: false },
      plant_id: { type: Sequelize.UUID, allowNull: true },
      record_label: { type: Sequelize.STRING(300), allowNull: true },
      due_at: { type: Sequelize.DATE, allowNull: false },
      step_key: { type: Sequelize.STRING(80), allowNull: false },
      step_label: { type: Sequelize.STRING(120), allowNull: true },
      severity: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'info' },
      title: { type: Sequelize.STRING(300), allowNull: false },
      body: { type: Sequelize.STRING(500), allowNull: true },
      link: { type: Sequelize.STRING(500), allowNull: true },
      status: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'pending' },
      dedupe_key: { type: Sequelize.STRING(300), allowNull: false, unique: true },
      channels: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      delivery: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      sent_at: { type: Sequelize.DATE, allowNull: true },
      last_error: { type: Sequelize.TEXT, allowNull: true },
      acknowledged_by: { type: Sequelize.UUID, allowNull: true },
      acknowledged_at: { type: Sequelize.DATE, allowNull: true },
      dismissed_by: { type: Sequelize.UUID, allowNull: true },
      dismissed_at: { type: Sequelize.DATE, allowNull: true },
      dismiss_reason: { type: Sequelize.TEXT, allowNull: true },
      resolved_at: { type: Sequelize.DATE, allowNull: true },
      resolution_reason: { type: Sequelize.STRING(200), allowNull: true },
      metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
      deleted_at: { type: Sequelize.DATE, allowNull: true },
    })
    await queryInterface.addIndex('tat_reminder_events', ['status'])
    await queryInterface.addIndex('tat_reminder_events', ['module'])
    await queryInterface.addIndex('tat_reminder_events', ['rule_id'])
    await queryInterface.addIndex('tat_reminder_events', ['source_key', 'source_record_id'])
    await queryInterface.addIndex('tat_reminder_events', ['plant_id'])
    await queryInterface.addIndex('tat_reminder_events', ['due_at'])
  },
  async down(queryInterface) {
    await queryInterface.dropTable('tat_reminder_events')
  },
}
