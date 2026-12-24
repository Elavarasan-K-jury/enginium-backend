const sequelize = require('../config/database')
const { registerPlantScopeHooks } = require('@aerospace/shared-utils')
const Product = require('./Product')
const Part = require('./Part')
const BOM = require('./BOM')
const EngineeringChangeNote = require('./EngineeringChangeNote')
const EngineeringChangeAction = require('./EngineeringChangeAction')
const EcnApproval = require('./EcnApproval')
const Mom = require('./Mom')
const MomAttendee = require('./MomAttendee')
const ProcessDetail = require('./ProcessDetail')
const ProcessMachineMapping = require('./ProcessMachineMapping')
const Project = require('./Project')
const ProjectProduct = require('./ProjectProduct')
const SubAssembly = require('./SubAssembly')
const SubAssemblyMaterial = require('./SubAssemblyMaterial')
const DrawingFolder = require('./DrawingFolder')
const Drawing = require('./Drawing')

registerPlantScopeHooks(sequelize)

DrawingFolder.belongsTo(DrawingFolder, { foreignKey: 'parentId', as: 'parent' })
DrawingFolder.hasMany(DrawingFolder, { foreignKey: 'parentId', as: 'children' })
DrawingFolder.hasMany(Drawing, { foreignKey: 'folderId', as: 'drawings' })
Drawing.belongsTo(DrawingFolder, { foreignKey: 'folderId', as: 'folder' })

Product.hasMany(SubAssembly, { foreignKey: 'productId', as: 'subAssemblies' })
SubAssembly.belongsTo(Product, { foreignKey: 'productId', as: 'product' })
SubAssembly.hasMany(SubAssemblyMaterial, { foreignKey: 'subAssemblyId', as: 'materials' })
SubAssemblyMaterial.belongsTo(SubAssembly, { foreignKey: 'subAssemblyId', as: 'subAssembly' })
SubAssemblyMaterial.belongsTo(Part, { foreignKey: 'partId', as: 'part' })
BOM.belongsTo(SubAssembly, { foreignKey: 'subAssemblyId', as: 'subAssembly' })

Project.hasMany(ProjectProduct, { foreignKey: 'projectId', as: 'assignments', onDelete: 'CASCADE' })
ProjectProduct.belongsTo(Project, { foreignKey: 'projectId', as: 'project' })
ProjectProduct.belongsTo(Product, { foreignKey: 'productId', as: 'product' })
Project.belongsToMany(Product, {
  through: ProjectProduct,
  foreignKey: 'projectId',
  otherKey: 'productId',
  as: 'products',
})
Product.belongsToMany(Project, {
  through: ProjectProduct,
  foreignKey: 'productId',
  otherKey: 'projectId',
  as: 'projects',
})

Mom.hasMany(MomAttendee, { foreignKey: 'momId', as: 'attendees' })
MomAttendee.belongsTo(Mom, { foreignKey: 'momId', as: 'mom' })
EngineeringChangeNote.hasMany(Mom, { foreignKey: 'ecnId', as: 'moms' })
Mom.belongsTo(EngineeringChangeNote, { foreignKey: 'ecnId', as: 'ecn' })

module.exports = {
  Product, Part, BOM, EngineeringChangeNote, EngineeringChangeAction, EcnApproval, Mom, MomAttendee,
  ProcessDetail, ProcessMachineMapping, Project, ProjectProduct,
  SubAssembly, SubAssemblyMaterial, DrawingFolder, Drawing, sequelize,
}
module.exports.default = sequelize
