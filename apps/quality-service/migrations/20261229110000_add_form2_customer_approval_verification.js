'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('fai_material_processes')
    if (!columns.customer_approval_verification) {
      await queryInterface.addColumn('fai_material_processes', 'customer_approval_verification', {
        type: Sequelize.STRING(255),
        allowNull: true,
        defaultValue: 'N/A',
      })
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('fai_material_processes')
    if (columns.customer_approval_verification) {
      await queryInterface.removeColumn('fai_material_processes', 'customer_approval_verification')
    }
  },
}
