const sequelize = require('../config/database')
const { registerPlantScopeHooks } = require('@aerospace/shared-utils')
const RouteCard = require('./RouteCard')
const RouteCardLine = require('./RouteCardLine')
const MachineSchedule = require('./MachineSchedule')
const LogEntry = require('./LogEntry')
const FixtureDetail = require('./FixtureDetail')
const Batch = require('./Batch')
const Tool = require('./Tool')
const Shift = require('./Shift')
const ShiftAssignment = require('./ShiftAssignment')
const ShiftRotation = require('./ShiftRotation')
const ShiftRotationEmployee = require('./ShiftRotationEmployee')
const ShiftSwap = require('./ShiftSwap')
const Holiday = require('./Holiday')

registerPlantScopeHooks(sequelize)

module.exports = {
  RouteCard, RouteCardLine, MachineSchedule, LogEntry, FixtureDetail, Batch, Tool, Shift, ShiftAssignment, ShiftRotation, ShiftRotationEmployee, ShiftSwap, Holiday, sequelize,
}
module.exports.default = sequelize
