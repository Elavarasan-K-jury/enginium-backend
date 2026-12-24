'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    const partColumns = await queryInterface.describeTable('parts')
    if (!partColumns.drawing_file_url) {
      await queryInterface.addColumn('parts', 'drawing_file_url', { type: Sequelize.STRING(500), allowNull: true })
    }
    if (!partColumns.drawing_file_name) {
      await queryInterface.addColumn('parts', 'drawing_file_name', { type: Sequelize.STRING(200), allowNull: true })
    }

    const processColumns = await queryInterface.describeTable('process_details')
    if (!processColumns.drawing_files) {
      await queryInterface.addColumn('process_details', 'drawing_files', { type: Sequelize.JSON, allowNull: true })
    }
  },

  async down(queryInterface) {
    const partColumns = await queryInterface.describeTable('parts')
    if (partColumns.drawing_file_url) await queryInterface.removeColumn('parts', 'drawing_file_url')
    if (partColumns.drawing_file_name) await queryInterface.removeColumn('parts', 'drawing_file_name')

    const processColumns = await queryInterface.describeTable('process_details')
    if (processColumns.drawing_files) await queryInterface.removeColumn('process_details', 'drawing_files')
  },
}
