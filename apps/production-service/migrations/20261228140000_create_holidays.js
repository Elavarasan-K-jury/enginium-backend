'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables()
    if (!tables.includes('holidays')) {
      await queryInterface.createTable('holidays', {
        id: {
          type: Sequelize.UUID,
          defaultValue: Sequelize.UUIDV4,
          primaryKey: true,
          allowNull: false,
        },
        name: { type: Sequelize.STRING(150), allowNull: false },
        date: { type: Sequelize.DATEONLY, allowNull: false },
        created_by: { type: Sequelize.UUID, allowNull: true },
        updated_by: { type: Sequelize.UUID, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }

    const indexes = await queryInterface.showIndex('holidays')
    if (!indexes.some((index) => index.name === 'uq_holidays_name_date')) {
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_name_date ON holidays (LOWER(name), date)'
      )
    }
    if (!indexes.some((index) => index.name === 'idx_holidays_date')) {
      await queryInterface.addIndex('holidays', ['date'], { name: 'idx_holidays_date' })
    }
  },

  async down(queryInterface) {
    const tables = await queryInterface.showAllTables()
    if (tables.includes('holidays')) {
      await queryInterface.dropTable('holidays')
    }
  },
}
