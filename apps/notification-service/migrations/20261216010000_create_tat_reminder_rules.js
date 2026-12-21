/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tat_reminder_rules', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      plant_id: { type: Sequelize.UUID, allowNull: true },
      name: { type: Sequelize.STRING(200), allowNull: false },
      module: { type: Sequelize.STRING(100), allowNull: false },
      source_key: { type: Sequelize.STRING(100), allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      start_field: { type: Sequelize.STRING(100), allowNull: true },
      due_field: { type: Sequelize.STRING(100), allowNull: true },
      duration_value: { type: Sequelize.INTEGER, allowNull: true },
      duration_unit: { type: Sequelize.STRING(20), allowNull: true },
      open_statuses: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      closed_statuses: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      reminder_steps: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
      recipients: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      channels: { type: Sequelize.JSONB, allowNull: false, defaultValue: ['in_app'] },
      subject_template: { type: Sequelize.STRING(500), allowNull: true },
      body_template: { type: Sequelize.TEXT, allowNull: true },
      lookahead_days: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 30 },
      lookback_days: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 90 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_by: { type: Sequelize.UUID, allowNull: true },
      updated_by: { type: Sequelize.UUID, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
      deleted_at: { type: Sequelize.DATE, allowNull: true },
    })
    await queryInterface.addIndex('tat_reminder_rules', ['source_key'])
    await queryInterface.addIndex('tat_reminder_rules', ['plant_id'])
    await queryInterface.addIndex('tat_reminder_rules', ['is_active'])
  },
  async down(queryInterface) {
    await queryInterface.dropTable('tat_reminder_rules')
  },
}
