'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const processColumns = await queryInterface.describeTable('process_details')
    if (!processColumns.standard_setup_minutes) {
      await queryInterface.addColumn('process_details', 'standard_setup_minutes', {
        type: Sequelize.DECIMAL(15, 4),
        allowNull: true,
      })
    }
    if (!processColumns.standard_cycle_minutes) {
      await queryInterface.addColumn('process_details', 'standard_cycle_minutes', {
        type: Sequelize.DECIMAL(15, 4),
        allowNull: true,
      })
    }
  },

  async down(queryInterface) {
    const processColumns = await queryInterface.describeTable('process_details')
    if (processColumns.standard_cycle_minutes) await queryInterface.removeColumn('process_details', 'standard_cycle_minutes')
    if (processColumns.standard_setup_minutes) await queryInterface.removeColumn('process_details', 'standard_setup_minutes')
  },
}
