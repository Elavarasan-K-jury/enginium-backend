const { productionService, manpowerEfficiencyService, shiftService, shiftAssignmentService, shiftRotationService, shiftSwapService, holidayService } = require('../services')
const { sendSuccess, sendPaginated } = require('@aerospace/shared-utils')
const { Batch, RouteCard, RouteCardLine, Tool, FixtureDetail } = require('../models')

function meta(req) {
  return { ip: req.ip, userAgent: req.headers['user-agent'], userId: req.user?.id, userEmail: req.user?.email }
}

function auditActor(req, statusCode = 200) {
  return {
    id: req.user?.id || null,
    roleSlug: req.user?.roleSlug || null,
    departmentId: req.user?.departmentId || null,
    plantId: req.user?.primaryPlantId || req.user?.plantId || null,
    method: req.method,
    path: req.originalUrl,
    statusCode,
    ip: req.ip,
    userAgent: req.headers['user-agent'] || null,
    sid: req.user?.sid || null,
  }
}

class ProductionController {

  /* ─────────── OPTIONS (lightweight pickers) ─────────── */

  async getBatchOptions(_req, res, next) {
    try {
      const rows = await Batch.findAll({
        attributes: ['id', 'batchNumber', 'productId', 'productNo', 'productName', 'batchQuantity'],
        order: [['createdAt', 'DESC']],
      })
      sendSuccess(res, rows)
    } catch (e) { next(e) }
  }

  async getRouteCardOptions(_req, res, next) {
    try {
      const cards = await RouteCard.findAll({
        attributes: ['id', 'routeCardNo', 'partNumberName', 'workOrderBatchNumber', 'status'],
        order: [['createdAt', 'DESC']],
      })
      const lines = await RouteCardLine.findAll({
        attributes: ['id', 'routeCardId'],
        where: { routeCardId: cards.map((c) => c.id) },
      })
      const byCard = {}
      for (const l of lines) {
        if (!byCard[l.routeCardId]) byCard[l.routeCardId] = []
        byCard[l.routeCardId].push({ id: l.id })
      }
      const rows = cards.map((c) => ({ ...c.toJSON(), lines: byCard[c.id] || [] }))
      sendSuccess(res, rows)
    } catch (e) { next(e) }
  }

  async getToolOptions(_req, res, next) {
    try {
      const rows = await Tool.findAll({
        attributes: ['id', 'partNumber', 'description'],
        order: [['createdAt', 'DESC']],
      })
      sendSuccess(res, rows)
    } catch (e) { next(e) }
  }

  async getFixtureDetailOptions(_req, res, next) {
    try {
      const rows = await FixtureDetail.findAll({
        attributes: ['id', 'fixtureId', 'fixtureName', 'linkedMachine'],
        order: [['createdAt', 'DESC']],
      })
      sendSuccess(res, rows)
    } catch (e) { next(e) }
  }

  /* ─────────── ROUTE CARD ─────────── */

  async findAllRouteCards(req, res, next) {
    try { const result = await productionService.findAllRouteCards(req.query); sendSuccess(res, result.data, 'Route cards fetched') }
    catch (e) { next(e) }
  }
  async createRouteCard(req, res, next) {
    try { const result = await productionService.createRouteCard(req.body, meta(req)); sendSuccess(res, result, 'Route card created', 201) }
    catch (e) { next(e) }
  }
  async findRouteCardById(req, res, next) {
    try { const result = await productionService.findRouteCardById(req.params.id); sendSuccess(res, result, 'Route card fetched') }
    catch (e) { next(e) }
  }
  async updateRouteCard(req, res, next) {
    try { const result = await productionService.updateRouteCard(req.params.id, req.body, meta(req)); sendSuccess(res, result, 'Route card updated') }
    catch (e) { next(e) }
  }
  async deleteRouteCard(req, res, next) {
    try { await productionService.deleteRouteCard(req.params.id, meta(req)); sendSuccess(res, null, 'Route card deleted') }
    catch (e) { next(e) }
  }

  /* ─────────── ROUTE CARD LINE ─────────── */

  async findAllRouteCardLines(req, res, next) {
    try { const result = await productionService.findAllRouteCardLines(req.query); sendSuccess(res, result.data, 'Route card lines fetched') }
    catch (e) { next(e) }
  }
  async createRouteCardLine(req, res, next) {
    try { const result = await productionService.createRouteCardLine(req.body, meta(req)); sendSuccess(res, result, 'Route card line created', 201) }
    catch (e) { next(e) }
  }
  async findRouteCardLineById(req, res, next) {
    try { const result = await productionService.findRouteCardLineById(req.params.id); sendSuccess(res, result, 'Route card line fetched') }
    catch (e) { next(e) }
  }
  async updateRouteCardLine(req, res, next) {
    try { const result = await productionService.updateRouteCardLine(req.params.id, req.body, meta(req)); sendSuccess(res, result, 'Route card line updated') }
    catch (e) { next(e) }
  }
  async deleteRouteCardLine(req, res, next) {
    try { await productionService.deleteRouteCardLine(req.params.id, meta(req)); sendSuccess(res, null, 'Route card line deleted') }
    catch (e) { next(e) }
  }

  /* ─────────── DEPARTMENT PROCESS STEPS ─────────── */

  async findDepartmentProcessSteps(req, res, next) {
    try {
      const result = await productionService.findDepartmentProcessSteps(req.query, req.user)
      sendPaginated(res, result.data, {
        total: result.total,
        page: result.page,
        limit: result.limit,
        scope: result.scope,
        canViewAll: result.canViewAll,
        myDepartmentId: result.myDepartmentId,
        myRoleId: result.myRoleId,
      }, 'Department process steps fetched')
    } catch (e) { next(e) }
  }

  /* ─────────── MACHINE SCHEDULE ─────────── */

  async findAllMachineSchedules(req, res, next) {
    try { const result = await productionService.findAllMachineSchedules(req.query); sendSuccess(res, result.data, 'Machine schedules fetched') }
    catch (e) { next(e) }
  }
  async createMachineSchedule(req, res, next) {
    try { const result = await productionService.createMachineSchedule(req.body, meta(req)); sendSuccess(res, result, 'Machine schedule created', 201) }
    catch (e) { next(e) }
  }
  async findMachineScheduleById(req, res, next) {
    try { const result = await productionService.findMachineScheduleById(req.params.id); sendSuccess(res, result, 'Machine schedule fetched') }
    catch (e) { next(e) }
  }
  async updateMachineSchedule(req, res, next) {
    try { const result = await productionService.updateMachineSchedule(req.params.id, req.body, meta(req)); sendSuccess(res, result, 'Machine schedule updated') }
    catch (e) { next(e) }
  }
  async deleteMachineSchedule(req, res, next) {
    try { await productionService.deleteMachineSchedule(req.params.id, meta(req)); sendSuccess(res, null, 'Machine schedule deleted') }
    catch (e) { next(e) }
  }

  /* ─────────── LOG ENTRY ─────────── */

  async findAllLogEntries(req, res, next) {
    try { const result = await productionService.findAllLogEntries(req.query); sendSuccess(res, result.data, 'Log entries fetched') }
    catch (e) { next(e) }
  }
  async createLogEntry(req, res, next) {
    try { const result = await productionService.createLogEntry(req.body, meta(req)); sendSuccess(res, result, 'Log entry created', 201) }
    catch (e) { next(e) }
  }
  async findLogEntryById(req, res, next) {
    try { const result = await productionService.findLogEntryById(req.params.id); sendSuccess(res, result, 'Log entry fetched') }
    catch (e) { next(e) }
  }
  async updateLogEntry(req, res, next) {
    try { const result = await productionService.updateLogEntry(req.params.id, req.body, meta(req)); sendSuccess(res, result, 'Log entry updated') }
    catch (e) { next(e) }
  }
  async deleteLogEntry(req, res, next) {
    try { await productionService.deleteLogEntry(req.params.id, meta(req)); sendSuccess(res, null, 'Log entry deleted') }
    catch (e) { next(e) }
  }

  /* ─────────── FIXTURE DETAIL ─────────── */

  async findAllFixtureDetails(req, res, next) {
    try { const result = await productionService.findAllFixtureDetails(req.query); sendSuccess(res, result.data, 'Fixture details fetched') }
    catch (e) { next(e) }
  }
  async createFixtureDetail(req, res, next) {
    try { const result = await productionService.createFixtureDetail(req.body, meta(req)); sendSuccess(res, result, 'Fixture detail created', 201) }
    catch (e) { next(e) }
  }
  async findFixtureDetailById(req, res, next) {
    try { const result = await productionService.findFixtureDetailById(req.params.id); sendSuccess(res, result, 'Fixture detail fetched') }
    catch (e) { next(e) }
  }
  async updateFixtureDetail(req, res, next) {
    try { const result = await productionService.updateFixtureDetail(req.params.id, req.body, meta(req)); sendSuccess(res, result, 'Fixture detail updated') }
    catch (e) { next(e) }
  }
  async deleteFixtureDetail(req, res, next) {
    try { await productionService.deleteFixtureDetail(req.params.id, meta(req)); sendSuccess(res, null, 'Fixture detail deleted') }
    catch (e) { next(e) }
  }

  async getStats(req, res, next) {
    try { const result = await productionService.getStats(req.query); sendSuccess(res, result, 'Production stats fetched') }
    catch (e) { next(e) }
  }

  /* ─────────── BATCH ─────────── */

  async findAllBatches(req, res, next) {
    try { const result = await productionService.findAllBatches(req.query); sendSuccess(res, result.data, 'Batches fetched') }
    catch (e) { next(e) }
  }
  async createBatch(req, res, next) {
    try { const result = await productionService.createBatch(req.body, meta(req)); sendSuccess(res, result, 'Batch created', 201) }
    catch (e) { next(e) }
  }
  async findBatchById(req, res, next) {
    try { const result = await productionService.findBatchById(req.params.id); sendSuccess(res, result, 'Batch fetched') }
    catch (e) { next(e) }
  }
  async updateBatch(req, res, next) {
    try { const result = await productionService.updateBatch(req.params.id, req.body, meta(req)); sendSuccess(res, result, 'Batch updated') }
    catch (e) { next(e) }
  }
  async deleteBatch(req, res, next) {
    try { await productionService.deleteBatch(req.params.id, meta(req)); sendSuccess(res, null, 'Batch deleted') }
    catch (e) { next(e) }
  }

  /* ─────────── TOOL ─────────── */

  async findAllTools(req, res, next) {
    try { const result = await productionService.findAllTools(req.query); sendSuccess(res, result.data, 'Tools fetched') }
    catch (e) { next(e) }
  }
  async createTool(req, res, next) {
    try { const result = await productionService.createTool(req.body, meta(req)); sendSuccess(res, result, 'Tool created', 201) }
    catch (e) { next(e) }
  }
  async findToolById(req, res, next) {
    try { const result = await productionService.findToolById(req.params.id); sendSuccess(res, result, 'Tool fetched') }
    catch (e) { next(e) }
  }
  async updateTool(req, res, next) {
    try { const result = await productionService.updateTool(req.params.id, req.body, meta(req)); sendSuccess(res, result, 'Tool updated') }
    catch (e) { next(e) }
  }
  async deleteTool(req, res, next) {
    try { await productionService.deleteTool(req.params.id, meta(req)); sendSuccess(res, null, 'Tool deleted') }
    catch (e) { next(e) }
  }

  /* ─────────── MANPOWER EFFICIENCY ─────────── */

  async getManpowerEfficiencySummary(req, res, next) {
    try {
      const result = await manpowerEfficiencyService.getSummary(req.query)
      sendSuccess(res, result, 'Manpower efficiency summary fetched')
    } catch (e) { next(e) }
  }

  async getManpowerEfficiencyWorkOrders(req, res, next) {
    try {
      const result = await manpowerEfficiencyService.getWorkOrders(req.query)
      sendPaginated(res, result.data, {
        total: result.total,
        page: result.page,
        limit: result.limit,
        summary: result.summary,
      }, 'Manpower efficiency work orders fetched')
    } catch (e) { next(e) }
  }

  async getManpowerEfficiencyBreakdown(req, res, next) {
    try {
      const result = await manpowerEfficiencyService.getBreakdown(req.query)
      sendSuccess(res, result, 'Manpower efficiency breakdown fetched')
    } catch (e) { next(e) }
  }

  async getManpowerEfficiencyByPerson(req, res, next) {
    try {
      const result = await manpowerEfficiencyService.getByPerson(req.query)
      sendPaginated(res, result.data, {
        total: result.total,
        page: result.page,
        limit: result.limit,
        summary: result.summary,
      }, 'Manpower efficiency by person fetched')
    } catch (e) { next(e) }
  }

  /* ─────────── SHIFT ─────────── */

  async findAllShifts(req, res, next) {
    try {
      const result = await shiftService.findAllShifts(req.query)
      sendPaginated(res, result.data, {
        total: result.total,
        page: result.page,
        limit: result.limit,
      }, 'Shifts fetched')
    } catch (e) { next(e) }
  }

  async createShift(req, res, next) {
    try {
      const result = await shiftService.createShift(req.body)
      sendSuccess(res, result, 'Shift created', 201)
    } catch (e) { next(e) }
  }

  async findShiftById(req, res, next) {
    try {
      const result = await shiftService.findShiftById(req.params.id)
      sendSuccess(res, result, 'Shift fetched')
    } catch (e) { next(e) }
  }

  async updateShift(req, res, next) {
    try {
      const result = await shiftService.updateShift(req.params.id, req.body)
      sendSuccess(res, result, 'Shift updated')
    } catch (e) { next(e) }
  }

  async deleteShift(req, res, next) {
    try {
      await shiftService.deleteShift(req.params.id)
      sendSuccess(res, null, 'Shift deleted')
    } catch (e) { next(e) }
  }

  async findAssignableShiftUsers(req, res, next) {
    try {
      const result = await shiftAssignmentService.findAssignableUsers()
      sendSuccess(res, result, 'Assignable users fetched')
    } catch (e) { next(e) }
  }

  async findCurrentShiftAssignments(req, res, next) {
    try {
      const result = await shiftAssignmentService.findCurrentAssignments(req.query)
      sendSuccess(res, result, 'Current shift assignments fetched')
    } catch (e) { next(e) }
  }

  async assignShift(req, res, next) {
    try {
      const result = await shiftAssignmentService.assignShift(req.body, req.user?.id)
      sendSuccess(res, result, 'Shift assigned', 201)
    } catch (e) { next(e) }
  }

  async findShiftAssignmentHistory(req, res, next) {
    try {
      const result = await shiftAssignmentService.findShiftHistory(req.query.userId, req.query)
      sendSuccess(res, result, 'Shift assignment history fetched')
    } catch (e) { next(e) }
  }

  async findEffectiveShiftAssignments(req, res, next) {
    try {
      const result = await shiftAssignmentService.findEffectiveShifts(req.query)
      sendSuccess(res, result, 'Effective shifts fetched')
    } catch (e) { next(e) }
  }

  /* ─────────── SHIFT ROTATION ─────────── */

  async findRotationGroups(req, res, next) {
    try {
      const result = await shiftRotationService.findRotationGroups(req.query.asOf)
      sendSuccess(res, result, 'Shift rotation groups fetched')
    } catch (e) { next(e) }
  }

  async findRotationEmployees(req, res, next) {
    try {
      const result = await shiftRotationService.findRotationEmployees(req.query)
      sendSuccess(res, result, 'Shift rotation employees fetched')
    } catch (e) { next(e) }
  }

  async findAllRotations(req, res, next) {
    try {
      const result = await shiftRotationService.findAllRotations(req.query)
      sendPaginated(res, result.data, {
        total: result.total,
        page: result.page,
        limit: result.limit,
      }, 'Shift rotations fetched')
    } catch (e) { next(e) }
  }

  async createRotation(req, res, next) {
    try {
      const result = await shiftRotationService.createRotation(req.body, auditActor(req, 201))
      sendSuccess(res, result, 'Shift rotation created', 201)
    } catch (e) { next(e) }
  }

  async updateRotation(req, res, next) {
    try {
      const result = await shiftRotationService.updateRotation(req.params.id, req.body, auditActor(req))
      sendSuccess(res, result, 'Shift rotation updated')
    } catch (e) { next(e) }
  }

  async cancelRotation(req, res, next) {
    try {
      const result = await shiftRotationService.cancelRotation(req.params.id, auditActor(req))
      sendSuccess(res, result, 'Shift rotation cancelled')
    } catch (e) { next(e) }
  }

  /* ─────────── SHIFT SWAP ─────────── */

  async findSwapEmployees(req, res, next) {
    try {
      const result = await shiftSwapService.findSwapEmployeeOptions(req.query)
      sendSuccess(res, result, 'Shift swap employees fetched')
    } catch (e) { next(e) }
  }

  async findAllSwaps(req, res, next) {
    try {
      const result = await shiftSwapService.findAllSwaps(req.query)
      sendPaginated(res, result.data, {
        total: result.total,
        page: result.page,
        limit: result.limit,
      }, 'Shift swaps fetched')
    } catch (e) { next(e) }
  }

  async createSwap(req, res, next) {
    try {
      const result = await shiftSwapService.createSwap(req.body, auditActor(req, 201))
      sendSuccess(res, result, 'Shift swap created', 201)
    } catch (e) { next(e) }
  }

  async updateSwap(req, res, next) {
    try {
      const result = await shiftSwapService.updateSwap(req.params.id, req.body, auditActor(req))
      sendSuccess(res, result, 'Shift swap updated')
    } catch (e) { next(e) }
  }

  async cancelSwap(req, res, next) {
    try {
      const result = await shiftSwapService.cancelSwap(req.params.id, auditActor(req))
      sendSuccess(res, result, 'Shift swap cancelled')
    } catch (e) { next(e) }
  }

  /* ─────────── HOLIDAYS ─────────── */

  async getHolidayYears(req, res, next) {
    try {
      const result = await holidayService.getYearMetadata()
      sendSuccess(res, result, 'Holiday years fetched')
    } catch (e) { next(e) }
  }

  async getHolidayCalendar(req, res, next) {
    try {
      const result = await holidayService.findHolidaysForYear(req.query)
      sendSuccess(res, result, 'Holiday calendar fetched')
    } catch (e) { next(e) }
  }

  async findAllHolidays(req, res, next) {
    try {
      const result = await holidayService.findAllHolidays(req.query)
      sendPaginated(res, result.data, {
        total: result.total,
        page: result.page,
        limit: result.limit,
      }, 'Holidays fetched')
    } catch (e) { next(e) }
  }

  async createHoliday(req, res, next) {
    try {
      const result = await holidayService.createHoliday(req.body, req.user?.id)
      sendSuccess(res, result, 'Holiday created', 201)
    } catch (e) { next(e) }
  }

  async updateHoliday(req, res, next) {
    try {
      const result = await holidayService.updateHoliday(req.params.id, req.body, req.user?.id)
      sendSuccess(res, result, 'Holiday updated')
    } catch (e) { next(e) }
  }

  async deleteHoliday(req, res, next) {
    try {
      const result = await holidayService.deleteHoliday(req.params.id)
      sendSuccess(res, result, 'Holiday deleted')
    } catch (e) { next(e) }
  }

  async bulkUploadHolidays(req, res, next) {
    try {
      const result = await holidayService.bulkUpload(req.body, req.user?.id)
      sendSuccess(res, result, 'Holidays uploaded', 201)
    } catch (e) { next(e) }
  }
}

module.exports = { ProductionController, productionController: new ProductionController() }
