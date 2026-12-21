'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('route_card_lines')
    if (!columns.department_id) {
      await queryInterface.addColumn('route_card_lines', 'department_id', {
        type: Sequelize.UUID,
        allowNull: true,
      })
    }
    if (!columns.role_id) {
      await queryInterface.addColumn('route_card_lines', 'role_id', {
        type: Sequelize.UUID,
        allowNull: true,
      })
    }
    const indexes = await queryInterface.showIndex('route_card_lines')
    if (!indexes.some((index) => index.name === 'idx_route_card_lines_department_role')) {
      await queryInterface.addIndex('route_card_lines', ['department_id', 'role_id'], {
        name: 'idx_route_card_lines_department_role',
      })
    }
  },

  async down(queryInterface) {
    const indexes = await queryInterface.showIndex('route_card_lines')
    if (indexes.some((index) => index.name === 'idx_route_card_lines_department_role')) {
      await queryInterface.removeIndex('route_card_lines', 'idx_route_card_lines_department_role')
    }
    const columns = await queryInterface.describeTable('route_card_lines')
    if (columns.role_id) await queryInterface.removeColumn('route_card_lines', 'role_id')
    if (columns.department_id) await queryInterface.removeColumn('route_card_lines', 'department_id')
  },
}
