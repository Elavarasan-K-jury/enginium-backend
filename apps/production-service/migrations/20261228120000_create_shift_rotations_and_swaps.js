'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables()

    if (!tables.includes('shift_rotations')) {
      await queryInterface.createTable('shift_rotations', {
        id: {
          type: Sequelize.UUID,
          defaultValue: Sequelize.UUIDV4,
          primaryKey: true,
          allowNull: false,
        },
        from_shift_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: 'shifts', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        to_shift_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: 'shifts', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        from_date: { type: Sequelize.DATEONLY, allowNull: false },
        to_date: { type: Sequelize.DATEONLY, allowNull: false },
        remarks: { type: Sequelize.STRING(500), allowNull: true },
        created_by: { type: Sequelize.UUID, allowNull: true },
        cancelled_at: { type: Sequelize.DATE, allowNull: true },
        cancelled_by: { type: Sequelize.UUID, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }

    if (!tables.includes('shift_rotation_employees')) {
      await queryInterface.createTable('shift_rotation_employees', {
        id: {
          type: Sequelize.UUID,
          defaultValue: Sequelize.UUIDV4,
          primaryKey: true,
          allowNull: false,
        },
        rotation_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: 'shift_rotations', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        user_id: { type: Sequelize.UUID, allowNull: false },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }

    if (!tables.includes('shift_swaps')) {
      await queryInterface.createTable('shift_swaps', {
        id: {
          type: Sequelize.UUID,
          defaultValue: Sequelize.UUIDV4,
          primaryKey: true,
          allowNull: false,
        },
        user1_id: { type: Sequelize.UUID, allowNull: false },
        user2_id: { type: Sequelize.UUID, allowNull: false },
        user1_shift_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: 'shifts', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        user2_shift_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: 'shifts', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        from_date: { type: Sequelize.DATEONLY, allowNull: false },
        to_date: { type: Sequelize.DATEONLY, allowNull: false },
        reason: { type: Sequelize.STRING(500), allowNull: true },
        created_by: { type: Sequelize.UUID, allowNull: true },
        cancelled_at: { type: Sequelize.DATE, allowNull: true },
        cancelled_by: { type: Sequelize.UUID, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }

    const constraints = [
      {
        table: 'shift_rotations',
        name: 'chk_shift_rotations_date_range',
        definition: 'from_date <= to_date',
      },
      {
        table: 'shift_rotations',
        name: 'chk_shift_rotations_distinct_shifts',
        definition: 'from_shift_id <> to_shift_id',
      },
      {
        table: 'shift_swaps',
        name: 'chk_shift_swaps_date_range',
        definition: 'from_date <= to_date',
      },
      {
        table: 'shift_swaps',
        name: 'chk_shift_swaps_distinct_users',
        definition: 'user1_id <> user2_id',
      },
      {
        table: 'shift_swaps',
        name: 'chk_shift_swaps_distinct_shifts',
        definition: 'user1_shift_id <> user2_shift_id',
      },
    ]

    for (const constraint of constraints) {
      const [rows] = await queryInterface.sequelize.query(
        `SELECT 1
         FROM pg_constraint
         WHERE conname = :name
           AND conrelid = CAST(:table AS regclass)`,
        { replacements: { name: constraint.name, table: constraint.table } }
      )
      if (rows.length === 0) {
        await queryInterface.sequelize.query(
          `ALTER TABLE "${constraint.table}" ADD CONSTRAINT "${constraint.name}" CHECK (${constraint.definition})`
        )
      }
    }

    const addIndexIfMissing = async (table, fields, name, options = {}) => {
      const indexes = await queryInterface.showIndex(table)
      if (!indexes.some((index) => index.name === name)) {
        await queryInterface.addIndex(table, fields, { name, ...options })
      }
    }

    await addIndexIfMissing('shift_rotations', ['from_date', 'to_date'], 'idx_shift_rotations_range')
    await addIndexIfMissing('shift_rotations', ['cancelled_at'], 'idx_shift_rotations_cancelled')
    await addIndexIfMissing('shift_rotations', ['from_shift_id'], 'idx_shift_rotations_from_shift')
    await addIndexIfMissing('shift_rotations', ['to_shift_id'], 'idx_shift_rotations_to_shift')
    await addIndexIfMissing('shift_rotation_employees', ['user_id'], 'idx_shift_rotation_employees_user')
    await addIndexIfMissing(
      'shift_rotation_employees',
      ['rotation_id', 'user_id'],
      'uq_shift_rotation_employees_rotation_user',
      { unique: true }
    )
    await addIndexIfMissing('shift_swaps', ['user1_id', 'from_date', 'to_date'], 'idx_shift_swaps_user1_range')
    await addIndexIfMissing('shift_swaps', ['user2_id', 'from_date', 'to_date'], 'idx_shift_swaps_user2_range')
    await addIndexIfMissing('shift_swaps', ['from_date', 'to_date'], 'idx_shift_swaps_range')
    await addIndexIfMissing('shift_swaps', ['cancelled_at'], 'idx_shift_swaps_cancelled')
  },

  async down(queryInterface) {
    const tables = await queryInterface.showAllTables()
    if (tables.includes('shift_rotation_employees')) {
      await queryInterface.dropTable('shift_rotation_employees')
    }
    if (tables.includes('shift_swaps')) {
      await queryInterface.dropTable('shift_swaps')
    }
    if (tables.includes('shift_rotations')) {
      await queryInterface.dropTable('shift_rotations')
    }
  },
}
