'use strict'

// GENERATED FROM MODELS — apps/engineering-service/migrations/drawings
// Source of truth: the model (see script header). Do not edit by hand.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Pre-existing database (adopted): table already there → record and stop
    const rows = await queryInterface.sequelize.query(
      "SELECT to_regclass('public.drawings') AS t",
      { type: 'SELECT' }
    );
    if (rows[0].t) return;

    await queryInterface.createTable('drawings', {
      id: {
        type: Sequelize.UUID,
        allowNull: false,
        primaryKey: true,
        defaultValue: Sequelize.UUIDV4,
      },
      plant_id: {
        type: Sequelize.UUID,
        allowNull: false,
      },
      folder_id: {
        type: Sequelize.UUID,
      },
      name: {
        type: Sequelize.STRING(200),
        allowNull: false,
      },
      extension: {
        type: Sequelize.STRING(20),
        allowNull: false,
        defaultValue: "",
      },
      file_key: {
        type: Sequelize.STRING(500),
        allowNull: false,
      },
      url: {
        type: Sequelize.STRING(1000),
        allowNull: false,
      },
      mimetype: {
        type: Sequelize.STRING(150),
      },
      size: {
        type: Sequelize.BIGINT,
      },
      drawing_no: {
        type: Sequelize.STRING(100),
      },
      revision: {
        type: Sequelize.STRING(50),
      },
      uploaded_by: {
        type: Sequelize.STRING(100),
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      deleted_at: {
        type: Sequelize.DATE,
      }
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('drawings');
  },
};
