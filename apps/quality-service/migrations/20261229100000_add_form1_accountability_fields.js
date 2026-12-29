'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const reportColumns = await queryInterface.describeTable('fai_reports')
    const reportAdditions = [
      ['manufacturing_process_reference', { type: Sequelize.STRING(500), allowNull: true }],
      ['supplier_code', { type: Sequelize.STRING(255), allowNull: true }],
      ['full_partial_fai', { type: Sequelize.STRING(20), allowNull: true }],
      ['baseline_part_number', { type: Sequelize.STRING(255), allowNull: true }],
      ['documented_nonconformance', { type: Sequelize.BOOLEAN, allowNull: true }],
      ['comments', { type: Sequelize.TEXT, allowNull: true }],
    ]
    for (const [name, definition] of reportAdditions) {
      if (!reportColumns[name]) await queryInterface.addColumn('fai_reports', name, definition)
    }

    const indexColumns = await queryInterface.describeTable('fai_index_parts')
    if (!indexColumns.part_type) {
      await queryInterface.addColumn('fai_index_parts', 'part_type', { type: Sequelize.STRING(255), allowNull: true })
    }
  },

  async down(queryInterface) {
    const reportColumns = await queryInterface.describeTable('fai_reports')
    for (const name of ['comments', 'documented_nonconformance', 'baseline_part_number', 'full_partial_fai', 'supplier_code', 'manufacturing_process_reference']) {
      if (reportColumns[name]) await queryInterface.removeColumn('fai_reports', name)
    }
    const indexColumns = await queryInterface.describeTable('fai_index_parts')
    if (indexColumns.part_type) await queryInterface.removeColumn('fai_index_parts', 'part_type')
  },
}
