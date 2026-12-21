'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('notification_logs')

    if (!table.source) {
      await queryInterface.addColumn('notification_logs', 'source', {
        type: Sequelize.STRING(50),
        allowNull: false,
        defaultValue: 'event',
      })
    }
    if (!table.body) {
      await queryInterface.addColumn('notification_logs', 'body', { type: Sequelize.TEXT })
    }
    if (!table.link) {
      await queryInterface.addColumn('notification_logs', 'link', { type: Sequelize.STRING(500) })
    }
    if (!table.data) {
      await queryInterface.addColumn('notification_logs', 'data', {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {},
      })
    }
    if (!table.message_id) {
      await queryInterface.addColumn('notification_logs', 'message_id', { type: Sequelize.STRING(500) })
    }
    if (!table.resent_from_id) {
      await queryInterface.addColumn('notification_logs', 'resent_from_id', { type: Sequelize.UUID })
    }

    await queryInterface.sequelize.query(`
      INSERT INTO notification_preferences
        (id, event_key, label, category, is_enabled, recipients, cc_recipients, "createdAt", "updatedAt")
      VALUES
        (gen_random_uuid(), 'tat_reminder', 'TAT Reminder Email', 'TAT', true, '[]'::jsonb, '[]'::jsonb, NOW(), NOW()),
        (gen_random_uuid(), 'test_email', 'Test Email', 'System', true, '[]'::jsonb, '[]'::jsonb, NOW(), NOW()),
        (gen_random_uuid(), 'direct_email', 'Direct Email', 'System', true, '[]'::jsonb, '[]'::jsonb, NOW(), NOW())
      ON CONFLICT (event_key) DO NOTHING
    `)

    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS notification_logs_created_at_idx ON notification_logs ("createdAt")')
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS notification_logs_status_idx ON notification_logs (status)')
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS notification_logs_event_key_idx ON notification_logs (event_key)')
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS notification_logs_source_idx ON notification_logs (source)')
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS notification_logs_source_idx')
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS notification_logs_event_key_idx')
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS notification_logs_status_idx')
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS notification_logs_created_at_idx')
    await queryInterface.sequelize.query("DELETE FROM notification_preferences WHERE event_key IN ('tat_reminder', 'test_email', 'direct_email')")

    for (const column of ['resent_from_id', 'message_id', 'data', 'link', 'body', 'source']) {
      await queryInterface.removeColumn('notification_logs', column)
    }
  },
}
