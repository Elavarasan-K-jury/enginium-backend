'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('fai_lines')
    const additions = [
      ['designed_qualified_tooling', { type: Sequelize.STRING(500), allowNull: true }],
      ['nonconformance_number', { type: Sequelize.STRING(255), allowNull: true }],
      ['inventory_number', { type: Sequelize.STRING(255), allowNull: true }],
      ['inspector_identification', { type: Sequelize.STRING(255), allowNull: true }],
    ]
    for (const [name, definition] of additions) {
      if (!columns[name]) await queryInterface.addColumn('fai_lines', name, definition)
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('fai_lines')
    for (const name of ['inspector_identification', 'inventory_number', 'nonconformance_number', 'designed_qualified_tooling']) {
      if (columns[name]) await queryInterface.removeColumn('fai_lines', name)
    }
  },
}
