'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('products')
    if (!columns.process_sheet_files) {
      await queryInterface.addColumn('products', 'process_sheet_files', {
        type: Sequelize.JSONB,
        allowNull: true,
        defaultValue: [],
      })
    }
    // Backfill: migrate the existing single process-sheet file into the new array.
    await queryInterface.sequelize.query(`
      UPDATE products
      SET process_sheet_files = CASE
        WHEN process_sheet_file_url IS NOT NULL AND process_sheet_file_url <> ''
          THEN jsonb_build_array(jsonb_build_object('name', COALESCE(process_sheet_file_name, 'Process Sheet'), 'url', process_sheet_file_url))
        ELSE '[]'::jsonb
      END
      WHERE process_sheet_files IS NULL OR process_sheet_files = '[]'::jsonb
    `)
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('products')
    if (columns.process_sheet_files) {
      await queryInterface.removeColumn('products', 'process_sheet_files')
    }
  },
}
