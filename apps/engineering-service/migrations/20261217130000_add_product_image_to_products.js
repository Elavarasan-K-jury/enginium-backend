'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('products')
    if (!columns.product_image_url) {
      await queryInterface.addColumn('products', 'product_image_url', { type: Sequelize.STRING(500), allowNull: true })
    }
    if (!columns.product_image_name) {
      await queryInterface.addColumn('products', 'product_image_name', { type: Sequelize.STRING(200), allowNull: true })
    }
  },
  async down(queryInterface) {
    const columns = await queryInterface.describeTable('products')
    if (columns.product_image_url) await queryInterface.removeColumn('products', 'product_image_url')
    if (columns.product_image_name) await queryInterface.removeColumn('products', 'product_image_name')
  },
}
