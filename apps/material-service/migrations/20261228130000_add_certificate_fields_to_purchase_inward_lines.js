'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('purchase_inward_lines')
    const additions = [
      ['certificate_no', { type: Sequelize.STRING(255), allowNull: true }],
      ['certificate_url', { type: Sequelize.STRING(500), allowNull: true }],
      ['certificate_file_name', { type: Sequelize.STRING(255), allowNull: true }],
    ]
    for (const [name, definition] of additions) {
      if (!columns[name]) await queryInterface.addColumn('purchase_inward_lines', name, definition)
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('purchase_inward_lines')
    for (const name of ['certificate_file_name', 'certificate_url', 'certificate_no']) {
      if (columns[name]) await queryInterface.removeColumn('purchase_inward_lines', name)
    }
  },
}
