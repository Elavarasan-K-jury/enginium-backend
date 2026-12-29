'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const indexColumns = await queryInterface.describeTable('fai_index_parts')
    const indexAdditions = [
      ['order_no', { type: Sequelize.STRING(100), allowNull: true }],
      ['supplier_name', { type: Sequelize.STRING(500), allowNull: true }],
      ['sub_assembly_code', { type: Sequelize.STRING(100), allowNull: true }],
      ['sub_assembly_name', { type: Sequelize.STRING(500), allowNull: true }],
      ['dc_reference', { type: Sequelize.STRING(100), allowNull: true }],
      ['dc_date', { type: Sequelize.DATEONLY, allowNull: true }],
    ]
    for (const [name, definition] of indexAdditions) {
      if (!indexColumns[name]) await queryInterface.addColumn('fai_index_parts', name, definition)
    }

    const materialColumns = await queryInterface.describeTable('fai_material_processes')
    const materialAdditions = [
      ['certificate_url', { type: Sequelize.STRING(500), allowNull: true }],
      ['certificate_file_name', { type: Sequelize.STRING(255), allowNull: true }],
      ['source_type', { type: Sequelize.STRING(50), allowNull: true }],
      ['source_key', { type: Sequelize.STRING(255), allowNull: true }],
    ]
    for (const [name, definition] of materialAdditions) {
      if (!materialColumns[name]) await queryInterface.addColumn('fai_material_processes', name, definition)
    }
  },

  async down(queryInterface) {
    const indexColumns = await queryInterface.describeTable('fai_index_parts')
    for (const name of ['dc_date', 'dc_reference', 'sub_assembly_name', 'sub_assembly_code', 'supplier_name', 'order_no']) {
      if (indexColumns[name]) await queryInterface.removeColumn('fai_index_parts', name)
    }

    const materialColumns = await queryInterface.describeTable('fai_material_processes')
    for (const name of ['source_key', 'source_type', 'certificate_file_name', 'certificate_url']) {
      if (materialColumns[name]) await queryInterface.removeColumn('fai_material_processes', name)
    }
  },
}
