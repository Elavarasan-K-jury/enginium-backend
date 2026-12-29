'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables()
    if (!tables.includes('shifts')) {
      await queryInterface.createTable('shifts', {
        id: {
          type: Sequelize.UUID,
          defaultValue: Sequelize.UUIDV4,
          primaryKey: true,
          allowNull: false,
        },
        name: { type: Sequelize.STRING(100), allowNull: false },
        description: { type: Sequelize.STRING(500), allowNull: true },
        start_date: { type: Sequelize.DATEONLY, allowNull: false },
        start_time: { type: Sequelize.STRING(5), allowNull: false },
        end_date: { type: Sequelize.DATEONLY, allowNull: false },
        end_time: { type: Sequelize.STRING(5), allowNull: false },
        total_working_minutes: { type: Sequelize.INTEGER, allowNull: false },
        weekly_off_days: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
        is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
        deleted_at: { type: Sequelize.DATE, allowNull: true },
      })
    }

    const indexes = await queryInterface.showIndex('shifts')
    if (!indexes.some((index) => index.name === 'idx_shifts_name_lower_unique')) {
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_shifts_name_lower_unique ON shifts (LOWER(name)) WHERE deleted_at IS NULL'
      )
    }
    if (!indexes.some((index) => index.name === 'idx_shifts_start_date')) {
      await queryInterface.addIndex('shifts', ['start_date'], { name: 'idx_shifts_start_date' })
    }
    if (!indexes.some((index) => index.name === 'idx_shifts_is_active')) {
      await queryInterface.addIndex('shifts', ['is_active'], { name: 'idx_shifts_is_active' })
    }
  },

  async down(queryInterface) {
    const tables = await queryInterface.showAllTables()
    if (tables.includes('shifts')) {
      await queryInterface.dropTable('shifts')
    }
  },
}
