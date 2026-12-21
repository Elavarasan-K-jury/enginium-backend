/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const tables = [
        ['tat_reminder_rules', ['createdAt', 'updatedAt', 'deletedAt']],
        ['tat_reminder_events', ['createdAt', 'updatedAt', 'deletedAt']],
        ['tat_reminder_runs', ['createdAt', 'updatedAt']],
      ]

      for (const [table, columns] of tables) {
        const description = await queryInterface.describeTable(table, { transaction })
        for (const column of columns) {
          const snake = column.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
          if (description[column] && !description[snake]) {
            await queryInterface.renameColumn(table, column, snake, { transaction })
          } else if (description[column] && description[snake]) {
            await queryInterface.sequelize.query(
              `UPDATE "${table}" SET "${snake}" = COALESCE("${snake}", "${column}")`,
              { transaction }
            )
            await queryInterface.removeColumn(table, column, { transaction })
          }
        }
      }

      await queryInterface.sequelize.query(
        `DO $$
         DECLARE constraint_row RECORD;
         BEGIN
           FOR constraint_row IN
             SELECT conname
             FROM pg_constraint
             WHERE conrelid = 'tat_reminder_events'::regclass
               AND contype = 'u'
               AND pg_get_constraintdef(oid) ILIKE '%(dedupe_key)%'
           LOOP
             EXECUTE format('ALTER TABLE tat_reminder_events DROP CONSTRAINT %I', constraint_row.conname);
           END LOOP;
         END $$;`,
        { transaction }
      )

      await queryInterface.sequelize.query(
        `DO $$
         DECLARE index_row RECORD;
         BEGIN
           FOR index_row IN
             SELECT indexname
             FROM pg_indexes
             WHERE tablename = 'tat_reminder_events'
               AND indexdef ILIKE '%UNIQUE INDEX%'
               AND indexdef ILIKE '%(dedupe_key)%'
           LOOP
             EXECUTE format('DROP INDEX IF EXISTS %I', index_row.indexname);
           END LOOP;
         END $$;`,
        { transaction }
      )

      await queryInterface.addIndex('tat_reminder_events', ['dedupe_key'], {
        unique: true,
        name: 'tat_reminder_events_dedupe_key_unique',
        transaction,
      })
    })
  },

  async down() {},
}
