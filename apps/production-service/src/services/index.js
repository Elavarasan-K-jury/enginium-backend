const { ProductionService, productionService } = require('./production.service')
const { ManpowerEfficiencyService, manpowerEfficiencyService } = require('./manpowerEfficiency.service')
const { ShiftService, shiftService } = require('./shift.service')
const { ShiftAssignmentService, shiftAssignmentService } = require('./shiftAssignment.service')
const { ShiftRotationService, shiftRotationService } = require('./shiftRotation.service')
const { ShiftSwapService, shiftSwapService } = require('./shiftSwap.service')
const { HolidayService, holidayService } = require('./holiday.service')

module.exports = { productionService, manpowerEfficiencyService, shiftService, shiftAssignmentService, shiftRotationService, shiftSwapService, holidayService }
