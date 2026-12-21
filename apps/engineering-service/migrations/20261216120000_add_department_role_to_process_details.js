'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('process_details')
    if (!columns.department_id) {
      await queryInterface.addColumn('process_details', 'department_id', {
        type: Sequelize.UUID,
        allowNull: true,
      })
    }
    if (!columns.role_id) {
      await queryInterface.addColumn('process_details', 'role_id', {
        type: Sequelize.UUID,
        allowNull: true,
      })
    }
    const indexes = await queryInterface.showIndex('process_details')
    if (!indexes.some((index) => index.name === 'idx_process_details_department_role')) {
      await queryInterface.addIndex('process_details', ['department_id', 'role_id'], {
        name: 'idx_process_details_department_role',
      })
    }
  },

  async down(queryInterface) {
    const indexes = await queryInterface.showIndex('process_details')
    if (indexes.some((index) => index.name === 'idx_process_details_department_role')) {
      await queryInterface.removeIndex('process_details', 'idx_process_details_department_role')
    }
    const columns = await queryInterface.describeTable('process_details')
    if (columns.role_id) await queryInterface.removeColumn('process_details', 'role_id')
    if (columns.department_id) await queryInterface.removeColumn('process_details', 'department_id')
  },
}
