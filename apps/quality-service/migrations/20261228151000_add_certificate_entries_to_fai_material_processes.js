'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('fai_material_processes')
    if (!columns.certificate_entries) {
      await queryInterface.addColumn('fai_material_processes', 'certificate_entries', {
        type: Sequelize.JSONB,
        allowNull: true,
      })
      await queryInterface.sequelize.query(`
        UPDATE fai_material_processes
        SET certificate_entries = jsonb_build_array(TRIM(cert_of_conformance_no))
        WHERE cert_of_conformance_no IS NOT NULL AND TRIM(cert_of_conformance_no) <> ''
      `)
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('fai_material_processes')
    if (columns.certificate_entries) await queryInterface.removeColumn('fai_material_processes', 'certificate_entries')
  },
}
