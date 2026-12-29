'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('purchase_inward_lines')
    if (!columns.certificate_entries) {
      await queryInterface.addColumn('purchase_inward_lines', 'certificate_entries', {
        type: Sequelize.JSONB,
        allowNull: true,
      })
      await queryInterface.sequelize.query(`
        UPDATE purchase_inward_lines
        SET certificate_entries = jsonb_build_array(TRIM(certificate_no))
        WHERE certificate_no IS NOT NULL AND TRIM(certificate_no) <> ''
      `)
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('purchase_inward_lines')
    if (columns.certificate_entries) await queryInterface.removeColumn('purchase_inward_lines', 'certificate_entries')
  },
}
