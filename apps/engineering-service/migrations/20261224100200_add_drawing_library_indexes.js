'use strict'

async function ensureIndex(queryInterface, table, fields, name) {
  let indexes
  try { indexes = await queryInterface.showIndex(table) } catch { return }
  if (!indexes.some((index) => index.name === name)) {
    await queryInterface.addIndex(table, fields, { name })
  }
}

async function dropIndexIfExists(queryInterface, table, name) {
  let indexes
  try { indexes = await queryInterface.showIndex(table) } catch { return }
  if (indexes.some((index) => index.name === name)) {
    await queryInterface.removeIndex(table, name)
  }
}

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await ensureIndex(queryInterface, 'drawing_folders', ['plant_id', 'parent_id'], 'drawing_folders_plant_parent_idx')
    await ensureIndex(queryInterface, 'drawings', ['plant_id', 'folder_id'], 'drawings_plant_folder_idx')
    await ensureIndex(queryInterface, 'drawings', ['plant_id', 'name'], 'drawings_plant_name_idx')
  },

  async down(queryInterface) {
    await dropIndexIfExists(queryInterface, 'drawings', 'drawings_plant_name_idx')
    await dropIndexIfExists(queryInterface, 'drawings', 'drawings_plant_folder_idx')
    await dropIndexIfExists(queryInterface, 'drawing_folders', 'drawing_folders_parent_idx')
    await dropIndexIfExists(queryInterface, 'drawing_folders', 'drawing_folders_plant_parent_idx')
  },
}
