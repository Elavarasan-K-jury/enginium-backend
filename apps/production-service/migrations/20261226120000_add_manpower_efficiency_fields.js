'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const lineColumns = await queryInterface.describeTable('route_card_lines')
    if (!lineColumns.standard_setup_minutes) {
      await queryInterface.addColumn('route_card_lines', 'standard_setup_minutes', {
        type: Sequelize.DECIMAL(15, 4),
        allowNull: true,
      })
    }
    if (!lineColumns.standard_cycle_minutes) {
      await queryInterface.addColumn('route_card_lines', 'standard_cycle_minutes', {
        type: Sequelize.DECIMAL(15, 4),
        allowNull: true,
      })
    }

    const logColumns = await queryInterface.describeTable('log_entries')
    if (!logColumns.route_card_line_id) {
      await queryInterface.addColumn('log_entries', 'route_card_line_id', {
        type: Sequelize.UUID,
        allowNull: true,
      })
    }
    if (!logColumns.operator_user_id) {
      await queryInterface.addColumn('log_entries', 'operator_user_id', {
        type: Sequelize.UUID,
        allowNull: true,
      })
    }
    if (!logColumns.duration_minutes) {
      await queryInterface.addColumn('log_entries', 'duration_minutes', {
        type: Sequelize.INTEGER,
        allowNull: true,
      })
    }

    const indexes = await queryInterface.showIndex('log_entries')
    if (!indexes.some((index) => index.name === 'idx_log_entries_route_card_line_id')) {
      await queryInterface.addIndex('log_entries', ['route_card_line_id'], {
        name: 'idx_log_entries_route_card_line_id',
      })
    }
    if (!indexes.some((index) => index.name === 'idx_log_entries_operator_user_id')) {
      await queryInterface.addIndex('log_entries', ['operator_user_id'], {
        name: 'idx_log_entries_operator_user_id',
      })
    }
  },

  async down(queryInterface) {
    const indexes = await queryInterface.showIndex('log_entries')
    if (indexes.some((index) => index.name === 'idx_log_entries_operator_user_id')) {
      await queryInterface.removeIndex('log_entries', 'idx_log_entries_operator_user_id')
    }
    if (indexes.some((index) => index.name === 'idx_log_entries_route_card_line_id')) {
      await queryInterface.removeIndex('log_entries', 'idx_log_entries_route_card_line_id')
    }

    const logColumns = await queryInterface.describeTable('log_entries')
    if (logColumns.duration_minutes) await queryInterface.removeColumn('log_entries', 'duration_minutes')
    if (logColumns.operator_user_id) await queryInterface.removeColumn('log_entries', 'operator_user_id')
    if (logColumns.route_card_line_id) await queryInterface.removeColumn('log_entries', 'route_card_line_id')

    const lineColumns = await queryInterface.describeTable('route_card_lines')
    if (lineColumns.standard_cycle_minutes) await queryInterface.removeColumn('route_card_lines', 'standard_cycle_minutes')
    if (lineColumns.standard_setup_minutes) await queryInterface.removeColumn('route_card_lines', 'standard_setup_minutes')
  },
}
