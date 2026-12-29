'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables()
    if (!tables.includes('shift_assignments')) {
      await queryInterface.createTable('shift_assignments', {
        id: {
          type: Sequelize.UUID,
          defaultValue: Sequelize.UUIDV4,
          primaryKey: true,
          allowNull: false,
        },
        user_id: { type: Sequelize.UUID, allowNull: false },
        shift_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: 'shifts', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        effective_from: { type: Sequelize.DATEONLY, allowNull: false },
        created_by: { type: Sequelize.UUID, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
        deleted_at: { type: Sequelize.DATE, allowNull: true },
      })
    }

    const [fkRows] = await queryInterface.sequelize.query(`
      SELECT 1
      FROM pg_constraint c
      JOIN pg_class t ON c.conrelid = t.oid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
      WHERE c.contype = 'f' AND t.relname = 'shift_assignments' AND a.attname = 'shift_id'
    `)
    if (fkRows.length === 0) {
      await queryInterface.addConstraint('shift_assignments', {
        fields: ['shift_id'],
        type: 'foreign key',
        name: 'fk_shift_assignments_shift',
        references: { table: 'shifts', field: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      })
    }

    const indexes = await queryInterface.showIndex('shift_assignments')
    if (!indexes.some((index) => index.name === 'uq_shift_assignments_user_effective')) {
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_shift_assignments_user_effective ON shift_assignments (user_id, effective_from) WHERE deleted_at IS NULL'
      )
    }
    if (!indexes.some((index) => index.name === 'idx_shift_assignments_shift_id')) {
      await queryInterface.addIndex('shift_assignments', ['shift_id'], { name: 'idx_shift_assignments_shift_id' })
    }
    if (!indexes.some((index) => index.name === 'idx_shift_assignments_user_effective')) {
      await queryInterface.addIndex('shift_assignments', ['user_id', 'effective_from'], { name: 'idx_shift_assignments_user_effective' })
    }
  },

  async down(queryInterface) {
    const tables = await queryInterface.showAllTables()
    if (tables.includes('shift_assignments')) {
      await queryInterface.dropTable('shift_assignments')
    }
  },
}
