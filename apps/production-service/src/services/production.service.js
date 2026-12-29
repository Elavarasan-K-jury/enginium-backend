const { Op } = require('sequelize')
const { sequelize, RouteCard, RouteCardLine, MachineSchedule, LogEntry, FixtureDetail, Batch, Tool } = require('../models')
const { AppError, NotFoundError, getPlantCode, getPlantSqlFilter, emitEvent, cacheInvalidatePattern, callInternalApi } = require('@aerospace/shared-utils')

const AUTH_SERVICE_URL = process.env.AUTH_SERVICE_URL || 'http://localhost:4001'

class ProductionService {

  _productCode(partNumberName) {
    const raw = String(partNumberName || '').trim()
    if (!raw) return ''
    if (raw.includes(' - ')) return raw.substring(0, raw.indexOf(' - ')).trim()
    if (raw.includes(' / ')) return raw.substring(0, raw.indexOf(' / ')).trim()
    return raw
  }

  async _canonicalProductUnit(productId, partNumberName, requested, fallback = 'pcs') {
    const code = this._productCode(partNumberName)
    const unit = String(requested || '').trim()
    if (!productId && !code) return unit || fallback
    const [rows] = await sequelize.query(
      `SELECT product_no, unit FROM products
       WHERE deleted_at IS NULL
         AND (id::text = :productId OR product_no = :code OR internal_pn = :code)
       ORDER BY (product_no = :code) DESC, created_at DESC
       LIMIT 1`,
      { replacements: { productId: String(productId || ''), code: code || '' } }
    )
    const product = rows?.[0]
    const canonical = product?.unit || null
    if (canonical && unit && unit !== canonical) {
      throw new AppError(400, `Unit ${unit} does not match the product unit ${canonical} for ${product?.product_no || code || productId}`)
    }
    return canonical || unit || fallback
  }

  _progressDateTime(date, time) {
    const rawDate = date
      ? (typeof date === 'string' ? date.slice(0, 10) : new Date(date).toISOString().slice(0, 10))
      : ''
    const rawTime = String(time || '').trim()
    if (!rawDate || !rawTime) return null
    const normalizedTime = /^\d{2}:\d{2}$/.test(rawTime) ? `${rawTime}:00` : rawTime
    const dt = new Date(`${rawDate}T${normalizedTime}`)
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString()
  }

  _progressMatch(a, b) {
    return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
  }

  async _attachRouteCardProgress(input) {
    const isArray = Array.isArray(input)
    const cards = (isArray ? input : [input])
      .filter(Boolean)
      .map((card) => {
        const plain = card && typeof card.toJSON === 'function' ? card.toJSON() : { ...card }
        plain.lines = (plain.lines || []).map((line) => (line && typeof line.toJSON === 'function' ? line.toJSON() : line))
        return plain
      })
    if (!cards.length) return isArray ? [] : input

    const routeCardNos = [...new Set(cards.map((c) => c.routeCardNo).filter(Boolean))]
    const batchIds = [...new Set(cards.map((c) => c.batchId).filter(Boolean))]
    const batchNumbers = [...new Set(cards.map((c) => c.workOrderBatchNumber).filter(Boolean))]

    const batchConds = []
    if (batchIds.length) batchConds.push({ id: { [Op.in]: batchIds } })
    if (batchNumbers.length) batchConds.push({ batchNumber: { [Op.in]: batchNumbers } })

    const ipiScope = getPlantSqlFilter('plant_id')
    const fiScope = getPlantSqlFilter('plant_id')
    const ipiConds = []
    const ipiRepl = {}
    if (routeCardNos.length) { ipiConds.push('route_card_no IN (:routeCardNos)'); ipiRepl.routeCardNos = routeCardNos }
    if (batchNumbers.length) { ipiConds.push('batch_number IN (:batchNumbers)'); ipiRepl.batchNumbers = batchNumbers }

    const [batches, logRows, scheduleRows, ipiRows, fiRows] = await Promise.all([
      batchConds.length ? Batch.findAll({ where: { [Op.or]: batchConds } }) : [],
      routeCardNos.length ? LogEntry.findAll({ where: { routeCardNo: { [Op.in]: routeCardNos } } }) : [],
      batchNumbers.length ? MachineSchedule.findAll({ where: { workOrderBatchNumber: { [Op.in]: batchNumbers } } }) : [],
      ipiConds.length
        ? sequelize.query(
            `SELECT route_card_no AS "routeCardNo", operation_detail AS "operationDetail",
                    batch_number AS "batchNumber", inspected_by AS "inspectedBy", status, result,
                    date, created_at AS "createdAt"
             FROM inprocess_inspections
             WHERE deleted_at IS NULL${ipiScope.clause} AND (${ipiConds.join(' OR ')})
             ORDER BY created_at DESC`,
            { replacements: { ...ipiRepl, ...ipiScope.replacements } }
          ).then((r) => r[0])
        : [],
      batchNumbers.length
        ? sequelize.query(
            `SELECT work_order_batch_number AS "workOrderBatchNumber", inspected_by AS "inspectedBy",
                    status, result, date, created_at AS "createdAt"
             FROM final_inspections
             WHERE deleted_at IS NULL${fiScope.clause} AND work_order_batch_number IN (:batchNumbers)
             ORDER BY created_at DESC`,
            { replacements: { batchNumbers, ...fiScope.replacements } }
          ).then((r) => r[0])
        : [],
    ])

    const batchById = new Map(batches.map((b) => [b.id, b]))
    const batchByNumber = new Map(batches.map((b) => [b.batchNumber, b]))
    const logs = logRows.map((l) => (l && typeof l.toJSON === 'function' ? l.toJSON() : l))
    const schedules = scheduleRows
      .map((s) => (s && typeof s.toJSON === 'function' ? s.toJSON() : s))
      .filter((s) => String(s.status || '').toLowerCase() !== 'cancelled')
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

    const enriched = cards.map((card) => {
      const cardBatchNumbers = new Set(
        [card.workOrderBatchNumber, card.batchId ? batchById.get(card.batchId)?.batchNumber : null].filter(Boolean)
      )
      const batch = card.batchId
        ? batchById.get(card.batchId) || null
        : card.workOrderBatchNumber
          ? batchByNumber.get(card.workOrderBatchNumber) || null
          : null
      const targetQtyRaw = Number(batch?.batchQuantity)
      const targetQty = Number.isFinite(targetQtyRaw) && targetQtyRaw > 0 ? targetQtyRaw : null
      const cardLogs = logs.filter((l) => l.routeCardNo === card.routeCardNo)

      const lines = [...(card.lines || [])]
        .sort((a, b) => Number(a.sequenceNo || 0) - Number(b.sequenceNo || 0))
        .map((line) => {
          const lineLogs = cardLogs.filter((l) => this._progressMatch(l.operationDetail, line.operationDetail))
          const producedQty = lineLogs.reduce((sum, l) => sum + (Number(l.quantityProduced) || 0), 0)
          const hasLoggedAccepted = lineLogs.some((l) => l.acceptedQty !== null && l.acceptedQty !== undefined && l.acceptedQty !== '')
          const hasLoggedRejected = lineLogs.some((l) => l.quantityRejected !== null && l.quantityRejected !== undefined && l.quantityRejected !== '')
          const lineAccepted = Number(line.acceptedQty)
          const lineRejected = Number(line.rejectedQty)
          const acceptedQty = hasLoggedAccepted
            ? lineLogs.reduce((sum, l) => sum + (Number(l.acceptedQty) || 0), 0)
            : (Number.isFinite(lineAccepted) ? lineAccepted : 0)
          const rejectedQty = hasLoggedRejected
            ? lineLogs.reduce((sum, l) => sum + (Number(l.quantityRejected) || 0), 0)
            : (Number.isFinite(lineRejected) ? lineRejected : 0)
          const qaDone = lineLogs.filter((l) => String(l.qaBy || '').trim()).length
          const qaStatus = qaDone === 0 ? 'Pending' : qaDone === lineLogs.length ? 'Completed' : 'Partial'

          const startTimes = lineLogs.map((l) => this._progressDateTime(l.date, l.startTime)).filter(Boolean).sort()
          const createdTimes = lineLogs.map((l) => l.createdAt).filter(Boolean).sort()
          const startedAt = startTimes[0] || createdTimes[0] || (line.status && line.status !== 'Pending' ? line.updatedAt || null : null)

          let completedAt = null
          if (String(line.status || '').toLowerCase() === 'completed') {
            const endTimes = lineLogs.map((l) => this._progressDateTime(l.endDate || l.date, l.endTime)).filter(Boolean).sort()
            const qaTimes = lineLogs.map((l) => l.qaAt).filter(Boolean).sort()
            completedAt = endTimes[endTimes.length - 1] || qaTimes[qaTimes.length - 1] || line.updatedAt || null
          }

          const inspection = line.isFinalInspection
            ? fiRows.find((i) => cardBatchNumbers.has(i.workOrderBatchNumber)) || null
            : ipiRows.find((i) => (i.routeCardNo === card.routeCardNo || cardBatchNumbers.has(i.batchNumber))
                && this._progressMatch(i.operationDetail, line.operationDetail)) || null

          const lineSchedules = schedules.filter((s) => cardBatchNumbers.has(s.workOrderBatchNumber)
            && this._progressMatch(s.operationDetail, line.operationDetail) && s.scheduledDate)
          const scheduledDate = lineSchedules
            .map((s) => String(s.scheduledDate).slice(0, 10))
            .filter(Boolean)
            .sort()
            .pop() || null
          const isCompleted = String(line.status || '').toLowerCase() === 'completed'
          const taskStatus = isCompleted ? 'Complete' : scheduledDate && scheduledDate < today ? 'Delayed' : 'Pending'

          return {
            id: line.id,
            routeCardId: line.routeCardId || card.id,
            departmentId: line.departmentId || null,
            roleId: line.roleId || null,
            sequenceNo: line.sequenceNo,
            operationDetail: line.operationDetail,
            description: line.description || null,
            machineAssigned: line.machineAssigned || null,
            isFinalInspection: !!line.isFinalInspection,
            status: line.status || 'Pending',
            targetQty,
            producedQty,
            progressPercent: targetQty ? Math.min(100, Math.round((producedQty / targetQty) * 1000) / 10) : null,
            acceptedQty,
            rejectedQty,
            qaStatus,
            startedAt,
            completedAt,
            inspectionStatus: inspection?.status || null,
            inspectionResult: inspection?.result || null,
            inspectedBy: inspection?.inspectedBy || null,
            scheduledDate,
            taskStatus,
          }
        })

      const percents = lines.map((l) => l.progressPercent).filter((p) => p != null)
      const completedProcesses = lines.filter((l) => String(l.status).toLowerCase() === 'completed').length
      const overallPercent = percents.length
        ? Math.round((percents.reduce((s, p) => s + p, 0) / percents.length) * 10) / 10
        : lines.length ? Math.round((completedProcesses / lines.length) * 1000) / 10 : 0
      const currentIdx = lines.findIndex((l) => String(l.status).toLowerCase() !== 'completed')

      return {
        ...card,
        progress: {
          targetQty,
          progressPercent: overallPercent,
          completedProcesses,
          totalProcesses: lines.length,
          currentProcess: currentIdx >= 0 ? lines[currentIdx].operationDetail : null,
          nextProcess: currentIdx >= 0 && lines[currentIdx + 1] ? lines[currentIdx + 1].operationDetail : null,
          lines,
        },
      }
    })

    return isArray ? enriched : enriched[0]
  }

  _dateOnly(value) {
    if (!value) return null
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return null
      return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
    }
    const text = String(value).trim()
    const datePart = text.match(/^(\d{4}-\d{2}-\d{2})/)
    if (datePart) return datePart[1]
    const parsed = new Date(text)
    if (Number.isNaN(parsed.getTime())) return null
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`
  }

  _timeSeconds(value) {
    const text = String(value || '').trim()
    const match = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
    if (!match) return null
    const hours = Number(match[1])
    const minutes = Number(match[2])
    const seconds = Number(match[3] || 0)
    if (hours > 23 || minutes > 59 || seconds > 59) return null
    return hours * 3600 + minutes * 60 + seconds
  }

  _durationHours(date, endDate, startTime, endTime) {
    const startDay = this._dateOnly(date)
    const startSeconds = this._timeSeconds(startTime)
    const endSeconds = this._timeSeconds(endTime)
    if (!startDay || startSeconds === null || endSeconds === null) return 0

    const endDay = this._dateOnly(endDate) || startDay
    const startMs = Date.parse(`${startDay}T00:00:00.000Z`) + startSeconds * 1000
    const endMs = Date.parse(`${endDay}T00:00:00.000Z`) + endSeconds * 1000
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0

    let diffMs = endMs - startMs
    if (diffMs < 0) diffMs += 24 * 60 * 60 * 1000
    return diffMs > 0 ? diffMs / (60 * 60 * 1000) : 0
  }

  _normalizeOperation(value) {
    return String(value || '').trim().toLowerCase()
  }

  _summarizeJobDelays({ lines = [], cards = [], batchById = new Map(), schedules = [], from, to } = {}) {
    const today = this._dateOnly(new Date())
    const fromDate = this._dateOnly(from)
    const toDate = this._dateOnly(to)
    const cutoff = toDate && toDate < today ? toDate : today
    const cardsById = new Map(cards.map((card) => [String(card.id), card]))
    const cardBatches = new Map()

    for (const card of cards) {
      const values = new Set()
      const direct = String(card.workOrderBatchNumber || '').trim()
      if (direct) values.add(direct)
      const batch = card.batchId ? batchById.get(String(card.batchId)) : null
      const batchNumber = String(batch?.batchNumber || '').trim()
      if (batchNumber) values.add(batchNumber)
      cardBatches.set(String(card.id), values)
    }

    const latestByBatchOperation = new Map()
    for (const schedule of schedules) {
      if (String(schedule.status || '').toLowerCase() === 'cancelled') continue
      const batch = String(schedule.workOrderBatchNumber || '').trim()
      const operation = this._normalizeOperation(schedule.operationDetail)
      const scheduledDate = this._dateOnly(schedule.scheduledDate)
      if (!batch || !operation || !scheduledDate) continue
      const key = `${batch}\u0000${operation}`
      const current = latestByBatchOperation.get(key)
      if (!current || scheduledDate > current) latestByBatchOperation.set(key, scheduledDate)
    }

    const delayed = new Map()
    let delayedOperations = 0

    for (const line of lines) {
      const card = cardsById.get(String(line.routeCardId))
      if (!card) continue
      const operation = this._normalizeOperation(line.operationDetail)
      if (!operation) continue

      let latestScheduledDate = null
      for (const batch of cardBatches.get(String(card.id)) || []) {
        const scheduledDate = latestByBatchOperation.get(`${batch}\u0000${operation}`)
        if (scheduledDate && (!latestScheduledDate || scheduledDate > latestScheduledDate)) {
          latestScheduledDate = scheduledDate
        }
      }

      if (!latestScheduledDate || latestScheduledDate >= today) continue
      if (latestScheduledDate > cutoff) continue
      if (fromDate && latestScheduledDate < fromDate) continue

      delayedOperations += 1
      const current = delayed.get(String(card.id)) || {
        routeCardId: card.id,
        routeCardNo: card.routeCardNo,
        delayedOperations: 0,
        oldestScheduledDate: latestScheduledDate,
      }
      current.delayedOperations += 1
      if (latestScheduledDate < current.oldestScheduledDate) {
        current.oldestScheduledDate = latestScheduledDate
      }
      delayed.set(String(card.id), current)
    }

    const items = [...delayed.values()]
      .sort((a, b) => a.oldestScheduledDate.localeCompare(b.oldestScheduledDate))
      .slice(0, 5)

    return { delayedCards: delayed.size, delayedOperations, items }
  }

  _normalizeMachineName(value) {
    const text = String(value || '').trim().replace(/\s+/g, ' ')
    if (!text || text.toLowerCase() === 'unassigned') return null
    return text
  }

  _summarizeProductionLogs(logs = []) {
    const round = (value) => Math.round((value + Number.EPSILON) * 100) / 100
    const productionCount = { produced: 0, accepted: 0, rejected: 0, byMonth: [] }
    const productionByMonth = new Map()
    const machines = new Map()
    let totalHoursRaw = 0
    let assignedHoursRaw = 0
    let unassignedHoursRaw = 0
    let unassignedLogCount = 0
    let unassignedProduced = 0
    let assignedProduced = 0

    for (const log of logs) {
      const produced = Number(log.quantityProduced) || 0
      const accepted = Number(log.acceptedQty) || 0
      const rejected = Number(log.quantityRejected) || 0
      productionCount.produced += produced
      productionCount.accepted += accepted
      productionCount.rejected += rejected

      const month = this._dateOnly(log.date)?.slice(0, 7)
      if (month) productionByMonth.set(month, (productionByMonth.get(month) || 0) + produced)

      const storedMinutes = Number(log.durationMinutes)
      const hours = Number.isFinite(storedMinutes) && storedMinutes > 0
        ? storedMinutes / 60
        : this._durationHours(log.date, log.endDate, log.startTime, log.endTime)
      if (hours > 0) totalHoursRaw += hours

      const machine = this._normalizeMachineName(log.machine)
      if (!machine) {
        unassignedLogCount += 1
        unassignedProduced += produced
        if (hours > 0) unassignedHoursRaw += hours
        continue
      }

      const key = machine.toUpperCase()
      const row = machines.get(key) || {
        machine,
        logCount: 0,
        hoursRaw: 0,
        produced: 0,
        accepted: 0,
        rejected: 0,
      }
      row.logCount += 1
      if (hours > 0) {
        row.hoursRaw += hours
        assignedHoursRaw += hours
      }
      row.produced += produced
      assignedProduced += produced
      row.accepted += accepted
      row.rejected += rejected
      machines.set(key, row)
    }

    productionCount.byMonth = [...productionByMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, quantity]) => ({ month, quantity }))

    const machineRows = [...machines.values()].sort((a, b) =>
      b.hoursRaw - a.hoursRaw
      || b.produced - a.produced
      || a.machine.localeCompare(b.machine)
    )
    const activeMachineCount = machineRows.filter((row) => row.hoursRaw > 0).length
    const totalHours = round(totalHoursRaw)
    const assignedHours = round(assignedHoursRaw)
    const unassignedHours = round(unassignedHoursRaw)
    const machineProductivityRows = machineRows.map((row) => ({
      machine: row.machine,
      logCount: row.logCount,
      hours: round(row.hoursRaw),
      produced: row.produced,
      accepted: row.accepted,
      rejected: row.rejected,
      unitsPerHour: row.hoursRaw > 0 ? round(row.produced / row.hoursRaw) : null,
      acceptedPerHour: row.hoursRaw > 0 ? round(row.accepted / row.hoursRaw) : null,
      hoursSharePercent: assignedHoursRaw > 0 ? round((row.hoursRaw / assignedHoursRaw) * 100) : 0,
    }))

    const machineHours = {
      totalHours,
      assignedHours,
      unassignedHours,
      machineCount: activeMachineCount,
      byMachine: machineRows
        .filter((row) => row.hoursRaw > 0)
        .slice(0, 10)
        .map((row) => ({ machine: row.machine, hours: round(row.hoursRaw) })),
    }

    const machineProductivity = {
      activeMachineCount,
      averageHoursPerMachine: activeMachineCount > 0 ? round(assignedHoursRaw / activeMachineCount) : 0,
      averageProductionPerMachine: activeMachineCount > 0 ? round(assignedProduced / activeMachineCount) : 0,
      productionPerHour: totalHoursRaw > 0 ? round(productionCount.produced / totalHoursRaw) : null,
      assignedHours,
      assignedProduced,
      unassignedHours,
      unassignedLogCount,
      unassignedProduced,
      byMachine: machineProductivityRows,
    }

    return { machineHours, machineProductivity, productionCount }
  }

  async _getProductionKpis({ from, to } = {}) {
    const fromDate = this._dateOnly(from)
    const toDate = this._dateOnly(to)
    const logWhere = {}
    if (fromDate || toDate) {
      logWhere.date = {}
      if (fromDate) logWhere.date[Op.gte] = fromDate
      if (toDate) logWhere.date[Op.lte] = toDate
    }

    const [logs, incompleteLines] = await Promise.all([
      LogEntry.findAll({
        where: logWhere,
        attributes: ['date', 'endDate', 'machine', 'startTime', 'endTime', 'durationMinutes', 'quantityProduced', 'acceptedQty', 'quantityRejected'],
        raw: true,
      }),
      RouteCardLine.findAll({
        where: { status: { [Op.notIn]: ['Completed', 'completed'] } },
        attributes: ['id', 'routeCardId', 'operationDetail', 'status'],
      }),
    ])

    const { machineHours, machineProductivity, productionCount } = this._summarizeProductionLogs(logs)

    let jobDelays = { delayedCards: 0, delayedOperations: 0, items: [] }
    if (incompleteLines.length) {
      const cardIds = [...new Set(incompleteLines.map((line) => line.routeCardId).filter(Boolean))]
      const cards = cardIds.length
        ? await RouteCard.findAll({
            where: { id: { [Op.in]: cardIds } },
            attributes: ['id', 'routeCardNo', 'batchId', 'workOrderBatchNumber'],
          })
        : []
      const batchIds = [...new Set(cards.map((card) => card.batchId).filter(Boolean))]
      const batches = batchIds.length
        ? await Batch.findAll({ where: { id: { [Op.in]: batchIds } }, attributes: ['id', 'batchNumber'] })
        : []
      const batchById = new Map(batches.map((batch) => [String(batch.id), batch]))
      const batchNumbers = [...new Set(cards.flatMap((card) => [
        card.workOrderBatchNumber,
        card.batchId ? batchById.get(String(card.batchId))?.batchNumber : null,
      ]).filter(Boolean))]
      const schedules = batchNumbers.length
        ? await MachineSchedule.findAll({
            where: { workOrderBatchNumber: { [Op.in]: batchNumbers } },
            attributes: ['workOrderBatchNumber', 'operationDetail', 'scheduledDate', 'status'],
          })
        : []

      jobDelays = this._summarizeJobDelays({
        lines: incompleteLines,
        cards,
        batchById,
        schedules,
        from: fromDate,
        to: toDate,
      })
    }

    return { jobDelays, machineHours, machineProductivity, productionCount }
  }

  /* ─────────── ROUTE CARD ─────────── */

  async findAllRouteCards(query) {
    const { search, status, page = 1, limit = 50 } = query
    const where = {}
    if (search) {
      where[Op.or] = [
        { routeCardNo: { [Op.iLike]: `%${search}%` } },
        { workOrderBatchNumber: { [Op.iLike]: `%${search}%` } },
        { partNumberName: { [Op.iLike]: `%${search}%` } },
      ]
    }
    if (status) where.status = status
    const offset = (page - 1) * limit
    const { rows, count } = await RouteCard.findAndCountAll({ where, offset, limit: parseInt(limit), order: [['createdAt', 'DESC']] })
    const cardIds = rows.map((r) => r.id)
    const lines = cardIds.length
      ? await RouteCardLine.findAll({ where: { routeCardId: { [Op.in]: cardIds } }, order: [['sequenceNo', 'ASC']] })
      : []
    const byCard = lines.reduce((acc, l) => {
      ;(acc[l.routeCardId] = acc[l.routeCardId] || []).push(l)
      return acc
    }, {})
    const data = rows.map((r) => {
      const item = r.toJSON()
      item.lines = byCard[r.id] || []
      return item
    })
    const enriched = await this._attachRouteCardProgress(data)
    return { data: enriched, total: count, page: parseInt(page), limit: parseInt(limit) }
  }

  async createRouteCard(data) {
    const header = data.header || data
    const lines = data.lines || []
    this.assertSingleFinalLine(lines)
    if (header.batchId) {
      const dup = await RouteCard.findOne({ where: { batchId: header.batchId } })
      if (dup) throw new AppError(409, `This batch already has route card "${dup.routeCardNo || dup.id}". Each batch can only have one route card.`)
    }
    const cardContext = {
      routeCardNo: header.routeCardNo || null,
      batchId: header.batchId || null,
      workOrderBatchNumber: header.workOrderBatchNumber || null,
    }
    await this.assertCompletionGate(cardContext, lines, header.status, { validateCompletedLines: true })
    const batch = header.batchId ? await Batch.findByPk(header.batchId) : null
    header.unit = await this._canonicalProductUnit(
      header.productId || batch?.productId,
      header.partNumberName || (batch ? `${batch.productNo || ''} - ${batch.productName || ''}` : ''),
      header.unit || batch?.unit
    )
    const card = await RouteCard.create(header)
    if (lines.length > 0) {
      await RouteCardLine.bulkCreate(lines.map((l) => ({ ...l, routeCardId: card.id })))
    }
    const result = await this.findRouteCardById(card.id)
    emitEvent('route_card.created', { routeCardId: card.id, routeCardNumber: card.routeCardNumber, productName: card.productName })
    return result
  }

  async findRouteCardById(id) {
    const card = await RouteCard.findByPk(id)
    if (!card) throw new NotFoundError('Route Card')
    const item = card.toJSON()
    item.lines = (await RouteCardLine.findAll({ where: { routeCardId: id }, order: [['sequenceNo', 'ASC']] })).map((l) => l.toJSON())
    return this._attachRouteCardProgress(item)
  }

  async updateRouteCard(id, data) {
    const card = await this.findRouteCardById(id)
    const header = data.header || data
    const { lines, ...headerData } = header
    const existing = (card.lines || []).map((l) => (l && typeof l.toJSON === 'function' ? l.toJSON() : l))
    const existingById = new Map(existing.map((l) => [l.id, l]))
    if (headerData.productId !== undefined || headerData.partNumberName !== undefined || headerData.batchId !== undefined || headerData.unit !== undefined) {
      const batch = (headerData.batchId ?? card.batchId) ? await Batch.findByPk(headerData.batchId ?? card.batchId) : null
      const contextChanged = headerData.productId !== undefined || headerData.partNumberName !== undefined || headerData.batchId !== undefined
      headerData.unit = await this._canonicalProductUnit(
        headerData.productId ?? card.productId ?? batch?.productId,
        headerData.partNumberName ?? card.partNumberName ?? (batch ? `${batch.productNo || ''} - ${batch.productName || ''}` : ''),
        headerData.unit !== undefined ? headerData.unit : contextChanged ? batch?.unit : (card.unit ?? batch?.unit)
      )
    }
    const incomingLines = data.lines || null
    const effectiveLines = incomingLines
      ? incomingLines.map((l, idx) => {
          const prev = l.id ? existingById.get(l.id) : null
          const merged = prev ? { ...prev, ...l } : { sequenceNo: idx + 1, ...l }
          if (prev) merged._prevStatus = prev.status || 'Pending'
          return merged
        })
      : existing
    this.assertSingleFinalLine(effectiveLines)
    if (headerData.batchId && headerData.batchId !== card.batchId) {
      const dup = await RouteCard.findOne({ where: { batchId: headerData.batchId } })
      if (dup) throw new AppError(409, `This batch already has route card "${dup.routeCardNo || dup.id}". Each batch can only have one route card.`)
    }
    await this.assertCompletionGate(card, effectiveLines, headerData.status, { validateCompletedLines: !!incomingLines, transitioningOnly: true })
    await RouteCard.update(headerData, { where: { id } })
    if (incomingLines) {
      const existingIds = new Set(existing.map((l) => l.id))
      const keepIds = []
      for (const l of incomingLines) {
        const { id: lineId, ...rest } = l
        if (lineId && existingIds.has(lineId)) {
          keepIds.push(lineId)
          await RouteCardLine.update(rest, { where: { id: lineId, routeCardId: id } })
        } else {
          const created = await RouteCardLine.create({ ...rest, routeCardId: id })
          keepIds.push(created.id)
        }
      }
      await RouteCardLine.destroy({ where: { routeCardId: id, id: { [Op.notIn]: keepIds } } })
    }
    return this.findRouteCardById(id)
  }

  async deleteRouteCard(id) {
    await this.findRouteCardById(id)
    await RouteCardLine.destroy({ where: { routeCardId: id } })
    await RouteCard.destroy({ where: { id } })
    return { id }
  }

  /* ─────────── ROUTE CARD LINE ─────────── */

  async findAllRouteCardLines(query) {
    const { search, routeCardId, page = 1, limit = 50 } = query
    const where = {}
    if (search) {
      where[Op.or] = [
        { operationDetail: { [Op.iLike]: `%${search}%` } },
        { machineAssigned: { [Op.iLike]: `%${search}%` } },
      ]
    }
    if (routeCardId) where.routeCardId = routeCardId
    const offset = (page - 1) * limit
    const { rows, count } = await RouteCardLine.findAndCountAll({ where, offset, limit: parseInt(limit), order: [['sequenceNo', 'ASC']] })
    return { data: rows, total: count, page: parseInt(page), limit: parseInt(limit) }
  }

  async createRouteCardLine(data) {
    if (data.isFinalInspection && data.routeCardId) {
      const existingFinal = await RouteCardLine.findOne({ where: { routeCardId: data.routeCardId, isFinalInspection: true } })
      if (existingFinal) throw new AppError(400, 'Only one final inspection process is allowed per route card.')
    }
    return RouteCardLine.create(data)
  }

  async findRouteCardLineById(id) {
    const line = await RouteCardLine.findByPk(id)
    if (!line) throw new NotFoundError('Route Card Line')
    return line
  }

  async updateRouteCardLine(id, data) {
    const line = await this.findRouteCardLineById(id)
    if (data.isFinalInspection) {
      const existingFinal = await RouteCardLine.findOne({ where: { routeCardId: line.routeCardId, id: { [Op.ne]: id }, isFinalInspection: true } })
      if (existingFinal) throw new AppError(400, 'Only one final inspection process is allowed per route card.')
    }
    const transitioningToCompleted = data.status === 'Completed' && line.status !== 'Completed'
    if (transitioningToCompleted) {
      const rc = await RouteCard.findByPk(line.routeCardId)
      const effective = { ...(line.toJSON ? line.toJSON() : line), ...data }
      let allLines = null
      if (effective.isFinalInspection) {
        const siblings = await RouteCardLine.findAll({ where: { routeCardId: line.routeCardId } })
        allLines = siblings.map((l) => {
          const json = l.toJSON ? l.toJSON() : l
          return l.id === id ? { ...json, ...data } : json
        })
      }
      await this.assertLineReady(rc, effective, `Operation "${effective.operationDetail || line.operationDetail || `#${line.sequenceNo}`}"`, allLines)
    }
    await line.update(data)
    return line
  }

  async deleteRouteCardLine(id) {
    const line = await this.findRouteCardLineById(id)
    await line.destroy()
    return { id }
  }

  /* ─────────── DEPARTMENT PROCESS STEPS ─────────── */

  _isUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || '').trim())
  }

  async _attachDepartmentProcessStepNames(rows) {
    if (!rows.length) return rows
    const departmentIds = [...new Set(rows.map((row) => row.departmentId).filter(Boolean).map(String))]
    const roleIds = [...new Set(rows.map((row) => row.roleId).filter(Boolean).map(String))]
    const [departmentRows] = departmentIds.length
      ? await sequelize.query(
          `SELECT id, name, slug, is_active AS "isActive", deleted_at AS "deletedAt"
           FROM departments
           WHERE id IN (:departmentIds)`,
          { replacements: { departmentIds } }
        )
      : [[]]
    const [roleRows] = roleIds.length
      ? await sequelize.query(
          `SELECT id, name, slug, department_id AS "departmentId", is_active AS "isActive", deleted_at AS "deletedAt"
           FROM roles
           WHERE id IN (:roleIds)`,
          { replacements: { roleIds } }
        )
      : [[]]
    const departmentById = new Map((departmentRows || []).map((row) => [String(row.id), row]))
    const roleById = new Map((roleRows || []).map((row) => [String(row.id), row]))
    return rows.map((row) => {
      const department = row.departmentId ? departmentById.get(String(row.departmentId)) : null
      const role = row.roleId ? roleById.get(String(row.roleId)) : null
      return {
        ...row,
        departmentName: row.departmentId ? (department?.name || 'Archived department') : null,
        roleName: row.roleId ? (role?.name || 'Archived role') : null,
        departmentArchived: Boolean(row.departmentId && (!department || department.deletedAt || department.isActive === false)),
        roleArchived: Boolean(row.roleId && (!role || role.deletedAt || role.isActive === false)),
      }
    })
  }

  async findDepartmentProcessSteps(query, user) {
    const page = Math.max(1, parseInt(query.page, 10) || 1)
    const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || 50))
    const perms = Array.isArray(user?.permissions) ? user.permissions : []
    const viewAll = !!user?.allAccess || perms.includes('ALL_ACCESS') || perms.includes('SYSTEM_ADMIN') || perms.includes('PRODUCTION_DEPARTMENT_PROCESS_STEPS_VIEW_ALL')
    const requestedScope = String(query.scope || '').trim().toLowerCase()
    const scope = viewAll ? 'all' : (requestedScope === 'my_department' ? 'my_department' : 'my_role')
    const requestedDepartment = String(query.departmentId || '').trim()
    const requestedRole = String(query.roleId || '').trim()
    const assignment = String(query.assignment || '').trim().toLowerCase()
    const statusFilter = String(query.status || '').trim().toLowerCase()
    const search = String(query.search || '').trim().toLowerCase()
    const dateFrom = this._dateOnly(query.dateFrom)
    const dateTo = this._dateOnly(query.dateTo)

    const emptyResult = () => ({
      data: [],
      total: 0,
      page,
      limit,
      scope,
      canViewAll: viewAll,
      myDepartmentId: user?.departmentId || null,
      myRoleId: user?.roleId || null,
    })

    const andConds = []
    if (viewAll) {
      if (requestedDepartment) {
        if (!this._isUuid(requestedDepartment)) throw new AppError(400, 'Invalid departmentId')
        andConds.push({ departmentId: requestedDepartment.toLowerCase() })
      }
      if (requestedRole) {
        if (!this._isUuid(requestedRole)) throw new AppError(400, 'Invalid roleId')
        andConds.push({ roleId: requestedRole.toLowerCase() })
      }
      if (assignment === 'unassigned') {
        andConds.push({ departmentId: { [Op.is]: null } }, { roleId: { [Op.is]: null } })
      } else if (assignment === 'assigned') {
        andConds.push({ departmentId: { [Op.ne]: null } }, { roleId: { [Op.ne]: null } })
      }
    } else {
      if (!user?.departmentId) return emptyResult()
      andConds.push({ departmentId: user.departmentId })
      if (scope === 'my_department') {
        andConds.push({ roleId: { [Op.ne]: null } })
        if (requestedRole) {
          if (!this._isUuid(requestedRole)) throw new AppError(400, 'Invalid roleId')
          andConds.push({ roleId: requestedRole.toLowerCase() })
        }
      } else {
        if (!user?.roleId) return emptyResult()
        andConds.push({ roleId: user.roleId })
      }
    }

    if (dateFrom || dateTo) {
      const cardScope = getPlantSqlFilter('plant_id')
      const dateConds = []
      const dateRepl = { ...cardScope.replacements }
      if (dateFrom) { dateConds.push('COALESCE(date_created, created_at::date) >= :dateFrom::date'); dateRepl.dateFrom = dateFrom }
      if (dateTo) { dateConds.push('COALESCE(date_created, created_at::date) <= :dateTo::date'); dateRepl.dateTo = dateTo }
      const [cardRows] = await sequelize.query(
        `SELECT id FROM route_cards
         WHERE deleted_at IS NULL${cardScope.clause} AND (${dateConds.join(' AND ')})`,
        { replacements: dateRepl }
      )
      const matchingCardIds = cardRows.map((r) => r.id)
      if (!matchingCardIds.length) return emptyResult()
      andConds.push({ routeCardId: { [Op.in]: matchingCardIds } })
    }

    const lineWhere = andConds.length ? { [Op.and]: andConds } : {}
    const lineModels = await RouteCardLine.findAll({
      where: lineWhere,
      order: [['sequenceNo', 'ASC']],
    })
    if (!lineModels.length) return emptyResult()

    const cardIds = [...new Set(lineModels.map((line) => line.routeCardId))]
    const cardModels = await RouteCard.findAll({ where: { id: { [Op.in]: cardIds } } })
    const linesByCard = new Map()
    for (const model of lineModels) {
      const line = model.toJSON ? model.toJSON() : { ...model }
      if (!linesByCard.has(line.routeCardId)) linesByCard.set(line.routeCardId, [])
      linesByCard.get(line.routeCardId).push(line)
    }
    const cardPayloads = cardModels.map((model) => {
      const card = model.toJSON ? model.toJSON() : { ...model }
      card.lines = linesByCard.get(card.id) || []
      return card
    }).filter((card) => card.lines.length > 0)
    if (!cardPayloads.length) return emptyResult()

    const cardsWithProgress = await this._attachRouteCardProgress(cardPayloads)
    let rows = cardsWithProgress.flatMap((card) => (card.progress?.lines || []).map((line) => ({
      ...line,
      routeCardNo: card.routeCardNo,
      workOrderId: card.workOrderId,
      batchId: card.batchId,
      productId: card.productId,
      workOrderBatchNumber: card.workOrderBatchNumber,
      partNumberName: card.partNumberName,
      unit: card.unit,
      revision: card.revision,
      routeCardDate: this._dateOnly(card.dateCreated) || this._dateOnly(card.createdAt),
      routeCardStatus: card.status,
      routeCardCreatedAt: card.createdAt,
    })))

    rows = await this._attachDepartmentProcessStepNames(rows)

    if (dateFrom || dateTo) {
      rows = rows.filter((row) => {
        const rowDate = row.routeCardDate
        if (!rowDate) return false
        if (dateFrom && rowDate < dateFrom) return false
        if (dateTo && rowDate > dateTo) return false
        return true
      })
    }

    if (statusFilter) {
      const accepted = new Set([statusFilter])
      if (statusFilter === 'complete' || statusFilter === 'completed') {
        accepted.add('complete')
        accepted.add('completed')
      }
      rows = rows.filter((row) => [
        row.status,
        row.taskStatus,
      ].some((value) => accepted.has(String(value || '').toLowerCase())))
    }

    if (search) {
      rows = rows.filter((row) => [
        row.routeCardNo,
        row.workOrderId,
        row.workOrderBatchNumber,
        row.partNumberName,
        row.operationDetail,
        row.description,
        row.machineAssigned,
        row.departmentName,
        row.roleName,
      ].some((value) => String(value || '').toLowerCase().includes(search)))
    }

    rows.sort((a, b) => {
      const timeA = new Date(a.routeCardCreatedAt || 0).getTime() || 0
      const timeB = new Date(b.routeCardCreatedAt || 0).getTime() || 0
      if (timeB !== timeA) return timeB - timeA
      const cardCompare = String(a.routeCardNo || '').localeCompare(String(b.routeCardNo || ''))
      if (cardCompare !== 0) return cardCompare
      return Number(a.sequenceNo || 0) - Number(b.sequenceNo || 0)
    })

    const total = rows.length
    const offset = (page - 1) * limit
    return {
      data: rows.slice(offset, offset + limit),
      total,
      page,
      limit,
      scope,
      canViewAll: viewAll,
      myDepartmentId: user?.departmentId || null,
      myRoleId: user?.roleId || null,
    }
  }

  /* ─────────── COMPLETION VALIDATION ─────────── */

  async countTestedSerials(rc, operationDetail) {
    if (!operationDetail) return 0
    const replacements = { operationDetail }
    const idClauses = []
    if (rc && rc.routeCardNo) {
      idClauses.push('i.route_card_no = :routeCardNo')
      replacements.routeCardNo = rc.routeCardNo
    }
    if (rc && rc.batchId) {
      idClauses.push('i.batch_id = :batchId')
      replacements.batchId = String(rc.batchId)
    }
    if (rc && rc.workOrderBatchNumber) {
      idClauses.push('i.batch_number = :batchNumber')
      replacements.batchNumber = rc.workOrderBatchNumber
    }
    if (idClauses.length === 0) return 0
    const plantScope = getPlantSqlFilter('i.plant_id')
    const sql = `
      SELECT COUNT(DISTINCT r.serial_number)::int AS cnt
      FROM inspection_readings r
      INNER JOIN inprocess_inspections i ON i.inspection_no = r.inspection_no
      WHERE r.deleted_at IS NULL
        AND i.deleted_at IS NULL
        AND r.inspection_type = 'In-process'
        AND i.operation_detail = :operationDetail${plantScope.clause}
        AND (${idClauses.join(' OR ')})
    `
    const [rows] = await sequelize.query(sql, { replacements: { ...replacements, ...plantScope.replacements } })
    return Number(rows?.[0]?.cnt || 0)
  }

  async countFinalTestedSerials(rc) {
    if (!rc || !rc.workOrderBatchNumber) return 0
    const plantScope = getPlantSqlFilter('f.plant_id')
    const sql = `
      SELECT COUNT(DISTINCT r.serial_number)::int AS cnt
      FROM inspection_readings r
      INNER JOIN final_inspections f ON f.inspection_no = r.inspection_no
      WHERE r.deleted_at IS NULL
        AND f.deleted_at IS NULL
        AND r.inspection_type = 'Final'
        AND f.work_order_batch_number = :batchNumber${plantScope.clause}
    `
    const [rows] = await sequelize.query(sql, { replacements: { batchNumber: rc.workOrderBatchNumber, ...plantScope.replacements } })
    return Number(rows?.[0]?.cnt || 0)
  }

  assertSingleFinalLine(lines) {
    const finals = (lines || []).filter((l) => l && l.isFinalInspection)
    if (finals.length > 1) {
      throw new AppError(400, 'Only one final inspection process is allowed per route card.')
    }
  }

  assertFinalUnlocked(line, allLines, label) {
    if (!line.isFinalInspection) return
    const pending = (allLines || []).filter((l) => !l.isFinalInspection && (l.status || 'Pending') !== 'Completed')
    if (pending.length > 0) {
      const names = pending.map((l) => `"${l.operationDetail || `#${l.sequenceNo}`}"`).join(', ')
      throw new AppError(400, `Complete all other processes before final inspection process "${line.operationDetail || label}". Pending: ${names}.`)
    }
  }

  assertQtyReady(line, label) {
    const accRaw = line.acceptedQty
    const rejRaw = line.rejectedQty
    const accMissing = accRaw === null || accRaw === undefined || accRaw === ''
    const rejMissing = rejRaw === null || rejRaw === undefined || rejRaw === ''
    if (accMissing) {
      throw new AppError(400, `${label}: Accepted Quantity is required before marking this process as Completed.`)
    }
    const acc = Number(accRaw)
    const rej = rejMissing ? 0 : Number(rejRaw)
    if (!Number.isFinite(acc) || acc < 0) {
      throw new AppError(400, `${label}: Accepted Quantity must be a non-negative number.`)
    }
    if (!Number.isFinite(rej) || rej < 0) {
      throw new AppError(400, `${label}: Rejected Quantity must be a non-negative number.`)
    }
    if (rej > 0 && !(line.rejectionRemarks && String(line.rejectionRemarks).trim())) {
      throw new AppError(400, `${label}: Rejection Remarks is required when Rejected Quantity is more than 0.`)
    }
  }

  async assertLineReady(rc, line, label, allLines = null) {
    if (!line || line.status !== 'Completed') return
    if (line.isFinalInspection) this.assertFinalUnlocked(line, allLines || [], label)
    this.assertQtyReady(line, label)
    const tested = line.isFinalInspection
      ? await this.countFinalTestedSerials(rc)
      : await this.countTestedSerials(rc, line.operationDetail)
    if (tested < 1) {
      throw new AppError(400, line.isFinalInspection
        ? `${label}: Please complete final inspection and test at least one serial number for this process and batch before marking status Completed.`
        : `${label}: Complete in-process inspection or test at least one serial number for this process and batch before marking status Completed.`)
    }
  }

  async assertCompletionGate(rc, effectiveLines, headerStatus, options = {}) {
    const list = Array.isArray(effectiveLines) ? effectiveLines : []
    const headerCompleting = headerStatus === 'Completed'
    if (headerCompleting) {
      if (list.length === 0) {
        throw new AppError(400, 'Route card cannot be marked Completed without any processes.')
      }
      for (const line of list) {
        if (line.status !== 'Completed') {
          throw new AppError(400, `Route card cannot be marked Completed while process "${line.operationDetail || `#${line.sequenceNo}`}" is ${line.status || 'Pending'}. All processes must be Completed first.`)
        }
      }
    }
    const candidates = list.filter((line) => {
      if (line.status !== 'Completed') return false
      if (headerCompleting) return true
      if (!options.validateCompletedLines) return false
      if (options.transitioningOnly) {
        return !line._prevStatus || line._prevStatus !== 'Completed'
      }
      return true
    })
    const seen = new Set()
    for (const line of candidates) {
      const key = line.id || `${line.sequenceNo}-${line.operationDetail}`
      if (seen.has(key)) continue
      seen.add(key)
      await this.assertLineReady(rc, line, `Process "${line.operationDetail || `#${line.sequenceNo}`}"`, list)
    }
  }

  /* ─────────── MACHINE SCHEDULE ─────────── */

  async findAllMachineSchedules(query) {
    const { search, machineName, status, page = 1, limit = 50 } = query
    const where = {}
    if (search) {
      where[Op.or] = [
        { scheduleId: { [Op.iLike]: `%${search}%` } },
        { machineName: { [Op.iLike]: `%${search}%` } },
        { workOrderBatchNumber: { [Op.iLike]: `%${search}%` } },
      ]
    }
    if (machineName) where.machineName = { [Op.iLike]: `%${machineName}%` }
    if (status) where.status = status
    const offset = (page - 1) * limit
    const { rows, count } = await MachineSchedule.findAndCountAll({ where, offset, limit: parseInt(limit), order: [['createdAt', 'DESC']] })
    return { data: rows, total: count, page: parseInt(page), limit: parseInt(limit) }
  }

  normalizeOperationDetail(value) {
    return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
  }

  async syncScheduledMachine(schedule, options = {}) {
    const batchNumber = String(schedule.workOrderBatchNumber || '').trim()
    const operationDetail = this.normalizeOperationDetail(schedule.operationDetail)
    const machineName = String(schedule.machineName || '').trim()
    if (!batchNumber || !operationDetail || !machineName) return 0

    const { transaction } = options
    const batches = await Batch.findAll({ where: { batchNumber }, attributes: ['id'], transaction })
    const batchIds = batches.map((b) => b.id)
    const cardWhere = batchIds.length
      ? { [Op.or]: [{ workOrderBatchNumber: batchNumber }, { batchId: { [Op.in]: batchIds } }] }
      : { workOrderBatchNumber: batchNumber }
    const cards = await RouteCard.findAll({ where: cardWhere, attributes: ['id'], transaction })
    if (!cards.length) return 0

    const lines = await RouteCardLine.findAll({
      where: { routeCardId: { [Op.in]: cards.map((c) => c.id) } },
      transaction,
    })
    const matching = lines.filter((line) => this.normalizeOperationDetail(line.operationDetail) === operationDetail)
    let updated = 0
    for (const line of matching) {
      if (line.machineAssigned === machineName) continue
      await line.update({ machineAssigned: machineName }, { transaction })
      updated += 1
    }
    return updated
  }

  async createMachineSchedule(data) {
    const schedule = await sequelize.transaction(async (transaction) => {
      const created = await MachineSchedule.create(data, { transaction })
      await this.syncScheduledMachine(created, { transaction })
      return created
    })
    await Promise.all([
      cacheInvalidatePattern('production:machine-schedules'),
      cacheInvalidatePattern('production:route-cards'),
      cacheInvalidatePattern('production:route-card-lines'),
    ])
    return schedule
  }

  async findMachineScheduleById(id, options = {}) {
    const schedule = await MachineSchedule.findByPk(id, options)
    if (!schedule) throw new NotFoundError('Machine Schedule')
    return schedule
  }

  async updateMachineSchedule(id, data) {
    const schedule = await sequelize.transaction(async (transaction) => {
      const existing = await this.findMachineScheduleById(id, { transaction })
      await existing.update(data, { transaction })
      await existing.reload({ transaction })
      await this.syncScheduledMachine(existing, { transaction })
      return existing
    })
    await Promise.all([
      cacheInvalidatePattern('production:machine-schedules'),
      cacheInvalidatePattern('production:route-cards'),
      cacheInvalidatePattern('production:route-card-lines'),
    ])
    return schedule
  }

  async deleteMachineSchedule(id) {
    const schedule = await this.findMachineScheduleById(id)
    await schedule.destroy()
    return { id }
  }

  /* ─────────── LOG ENTRY ─────────── */

  async findAllLogEntries(query) {
    const { search, routeCardNo, operatorName, page = 1, limit = 50 } = query
    const where = {}
    if (search) {
      where[Op.or] = [
        { logNo: { [Op.iLike]: `%${search}%` } },
        { routeCardNo: { [Op.iLike]: `%${search}%` } },
        { operatorName: { [Op.iLike]: `%${search}%` } },
      ]
    }
    if (routeCardNo) where.routeCardNo = { [Op.iLike]: `%${routeCardNo}%` }
    if (operatorName) where.operatorName = { [Op.iLike]: `%${operatorName}%` }
    const offset = (page - 1) * limit
    const { rows, count } = await LogEntry.findAndCountAll({ where, offset, limit: parseInt(limit), order: [['createdAt', 'DESC']] })
    return { data: rows, total: count, page: parseInt(page), limit: parseInt(limit) }
  }

  async batchTargetFor(routeCardNo) {
    const rc = await RouteCard.findOne({ where: { routeCardNo } })
    if (!rc) return null
    const batch = rc.batchId
      ? await Batch.findByPk(rc.batchId)
      : rc.workOrderBatchNumber
        ? await Batch.findOne({ where: { batchNumber: rc.workOrderBatchNumber } })
        : null
    if (!batch || !batch.batchQuantity) return null
    const target = Number(batch.batchQuantity)
    return Number.isFinite(target) && target > 0 ? target : null
  }

  async assertFinalLogQaGate(data) {
    if (!data.routeCardNo || !data.operationDetail) return
    const rc = await RouteCard.findOne({ where: { routeCardNo: data.routeCardNo } })
    if (!rc) return
    const lines = await RouteCardLine.findAll({ where: { routeCardId: rc.id } })
    const finalLine = lines.find((l) => l.isFinalInspection === true)
    if (!finalLine || data.operationDetail !== finalLine.operationDetail) return
    const bns = []
    if (rc.workOrderBatchNumber) bns.push(rc.workOrderBatchNumber)
    if (rc.batchId) {
      const batch = await Batch.findByPk(rc.batchId)
      if (batch && batch.batchNumber && !bns.includes(batch.batchNumber)) bns.push(batch.batchNumber)
    }
    if (bns.length) {
      const bnConds = bns.map((_, i) => `work_order_batch_number = :bn${i}`).join(' OR ')
      const bnRepl = {}
      bns.forEach((b, i) => { bnRepl[`bn${i}`] = b })
      const plantScope = getPlantSqlFilter('plant_id')
      const [fiRows] = await sequelize.query(
        `SELECT 1 FROM final_inspections
         WHERE status = 'Completed' AND deleted_at IS NULL${plantScope.clause}
           AND (${bnConds})
         LIMIT 1`,
        { replacements: { ...bnRepl, ...plantScope.replacements } }
      )
      if (!fiRows.length) {
        throw new AppError(400, 'Complete final inspection first, then enter the log for this process.')
      }
    }
    const logs = await LogEntry.findAll({ where: { routeCardNo: data.routeCardNo } })
    const qaDone = new Set(logs.filter((l) => (l.qaBy || '').trim()).map((l) => l.operationDetail))
    const missing = lines.filter((l) => l.isFinalInspection !== true && !qaDone.has(l.operationDetail))
    if (missing.length) {
      const names = missing.map((l) => `"${l.operationDetail || `#${l.sequenceNo}`}"`).join(', ')
      throw new AppError(400, `QA must be submitted for ${names} before logging the final inspection process.`)
    }
  }

  _strictDurationMinutes({ date, endDate, startTime, endTime } = {}) {
    const startDay = this._dateOnly(date)
    const endDay = this._dateOnly(endDate) || startDay
    const startSeconds = this._timeSeconds(startTime)
    const endSeconds = this._timeSeconds(endTime)
    if (!startDay || !endDay || startSeconds === null || endSeconds === null) {
      throw new AppError(400, 'Date, start time and end time are required to log work')
    }
    const startMs = Date.parse(`${startDay}T00:00:00.000Z`) + startSeconds * 1000
    const endMs = Date.parse(`${endDay}T00:00:00.000Z`) + endSeconds * 1000
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      throw new AppError(400, 'Invalid log date or time')
    }
    const diffMs = endMs - startMs
    if (diffMs <= 0) {
      throw new AppError(400, 'End time must be after start time. For overnight work, set an end date.')
    }
    if (diffMs > 24 * 60 * 60 * 1000) {
      throw new AppError(400, 'Log duration cannot exceed 24 hours')
    }
    const minutes = Math.round(diffMs / 60000)
    if (minutes <= 0) throw new AppError(400, 'Log duration must be at least one minute')
    return minutes
  }

  async _resolveOperatorName(userId, fallbackName) {
    if (!userId) throw new AppError(401, 'Authenticated operator is required to log work')
    try {
      const result = await callInternalApi(`${AUTH_SERVICE_URL}/internal/users/${userId}`)
      const name = String(result?.data?.name || '').trim()
      if (name) return name
    } catch (err) { /* fall back to snapshot below */ }
    return String(fallbackName || '').trim() || 'Operator'
  }

  async _resolveLogLine(data) {
    const routeCardNo = String(data.routeCardNo || '').trim()
    const rc = await RouteCard.findOne({ where: { routeCardNo } })
    if (!rc) throw new AppError(400, `Route card "${routeCardNo}" was not found`)
    const lines = await RouteCardLine.findAll({ where: { routeCardId: rc.id }, order: [['sequenceNo', 'ASC']] })
    let line = null
    if (data.routeCardLineId) {
      line = lines.find((l) => String(l.id) === String(data.routeCardLineId))
      if (!line) throw new AppError(400, 'Selected operation line does not belong to this route card')
      if (data.operationDetail && this._normalizeOperation(data.operationDetail) !== this._normalizeOperation(line.operationDetail)) {
        throw new AppError(400, 'Selected operation line does not match the operation')
      }
    } else {
      const operation = this._normalizeOperation(data.operationDetail)
      if (!operation) throw new AppError(400, 'Select a route card operation before logging work')
      const matches = lines.filter((l) => this._normalizeOperation(l.operationDetail) === operation)
      if (matches.length > 1) throw new AppError(400, 'Multiple route-card operations match this operation. Select the exact operation line.')
      if (!matches.length) throw new AppError(400, `Operation "${data.operationDetail}" is not on route card "${routeCardNo}"`)
      line = matches[0]
    }
    return { rc, line }
  }

  async createLogEntry(data, meta = {}) {
    if (!data.quantityProduced || data.quantityProduced <= 0) {
      throw new AppError(400, 'Quantity produced must be more than 0')
    }
    const durationMinutes = this._strictDurationMinutes(data)
    const operatorName = await this._resolveOperatorName(meta.userId, data.operatorName || meta.userEmail)
    const { rc, line } = await this._resolveLogLine(data)
    const payload = {
      ...data,
      routeCardNo: rc.routeCardNo,
      routeCardLineId: line.id,
      operationDetail: line.operationDetail,
      operatorUserId: meta.userId,
      operatorName,
      durationMinutes,
    }
    await this.assertFinalLogQaGate(payload)
    const target = await this.batchTargetFor(payload.routeCardNo)
    if (target != null) {
      const entries = await LogEntry.findAll({ where: { routeCardNo: payload.routeCardNo } })
      const produced = entries
        .filter((e) => e.routeCardLineId === line.id || (!e.routeCardLineId && e.operationDetail === payload.operationDetail))
        .reduce((sum, e) => sum + (e.quantityProduced || 0), 0)
      const remaining = target - produced
      if (payload.quantityProduced > remaining) {
        throw new AppError(400, `Quantity produced (${payload.quantityProduced}) exceeds the remaining batch target for this operation (${remaining}). Max ${remaining} allowed.`)
      }
    }
    const logNo = payload.logNo || await this.nextLogNo(payload.date)
    const entry = await LogEntry.create({ ...payload, logNo })
    await this.syncProcessStatus(entry)
    await Promise.all([
      cacheInvalidatePattern('production:machine-schedules'),
      cacheInvalidatePattern('production:route-cards'),
      cacheInvalidatePattern('production:route-card-lines'),
    ])
    return entry
  }

  async nextLogNo(date) {
    const d = (date || new Date().toISOString().slice(0, 10)).replace(/-/g, '')
    const plantCode = getPlantCode()
    const prefix = `${plantCode ? `${plantCode}-` : ''}LOG-${d}-`
    const latest = await LogEntry.findOne({ where: { logNo: { [Op.like]: `${prefix}%` } }, order: [['logNo', 'DESC']], paranoid: false })
    const num = latest ? (parseInt(String(latest.logNo).split('-').pop() || '0', 10) + 1) : 1
    return `${prefix}${String(num).padStart(3, '0')}`
  }

  async syncProcessStatus(entry) {
    const { routeCardNo } = entry
    const rc = await RouteCard.findOne({ where: { routeCardNo } })
    if (!rc) return
    const target = await this.batchTargetFor(routeCardNo)
    const allEntries = await LogEntry.findAll({ where: { routeCardNo } })
    const lines = await RouteCardLine.findAll({ where: { routeCardId: rc.id } })
    for (const line of lines) {
      // Never reopen a line that was already marked Completed (log QA / late logs must not revert it)
      if (line.status === 'Completed') continue
      const produced = allEntries
        .filter((e) => e.operationDetail === line.operationDetail)
        .reduce((sum, e) => sum + (e.quantityProduced || 0), 0)
      let lineStatus = target != null && produced >= target ? 'Completed' : produced > 0 ? 'In Progress' : 'Pending'
      await line.update({ status: lineStatus })
    }
    const headerStatus = lines.length > 0 && lines.every((l) => l.status === 'Completed')
      ? 'Completed'
      : lines.some((l) => l.status === 'In Progress')
        ? 'In Progress'
        : lines.some((l) => l.status === 'On Hold')
          ? 'On Hold'
          : 'Pending'
    await RouteCard.update({ status: headerStatus }, { where: { id: rc.id } })
    const allSchedules = await MachineSchedule.findAll({ where: { workOrderBatchNumber: rc.workOrderBatchNumber || null } })
    for (const schedule of allSchedules) {
      const matchingLine = lines.find((l) => l.operationDetail === schedule.operationDetail)
      if (matchingLine) {
        const machineStatus = matchingLine.status === 'Completed' ? 'Completed'
          : matchingLine.status === 'In Progress' ? 'In Progress'
            : 'Scheduled'
        if (schedule.status !== machineStatus) {
          await schedule.update({ status: machineStatus })
        }
      }
    }
  }

  async findLogEntryById(id) {
    const entry = await LogEntry.findByPk(id)
    if (!entry) throw new NotFoundError('Log Entry')
    return entry
  }

  async updateLogEntry(id, data) {
    const entry = await this.findLogEntryById(id)
    const qaFields = ['acceptedQty', 'quantityRejected', 'rejectionReason', 'remarks', 'qaBy', 'qaAt']
    const forbidden = Object.keys(data).filter((k) => !qaFields.includes(k))
    if (forbidden.length > 0) {
      throw new AppError(400, `Log entry details (${forbidden.join(', ')}) cannot be changed after the entry is saved. Add a new entry or enter QA details instead.`)
    }
    const accepted = data.acceptedQty ?? entry.acceptedQty ?? 0
    const rejected = data.quantityRejected ?? entry.quantityRejected ?? 0
    if (accepted < 0 || rejected < 0) {
      throw new AppError(400, 'Accepted and rejected quantities cannot be negative')
    }
    if (accepted + rejected > entry.quantityProduced) {
      throw new AppError(400, `Accepted + Rejected (${accepted + rejected}) exceeds Quantity Produced (${entry.quantityProduced}) for this log entry`)
    }
    if (rejected > 0 && !(data.rejectionReason ?? entry.rejectionReason)) {
      throw new AppError(400, 'Rejection reason is required when quantity is rejected')
    }
    await entry.update(data)
    await Promise.all([
      cacheInvalidatePattern('production:log-entries'),
      cacheInvalidatePattern('production:route-cards'),
      cacheInvalidatePattern('production:route-card-lines'),
    ])
    return entry
  }

  async deleteLogEntry(id) {
    const entry = await this.findLogEntryById(id)
    await entry.destroy()
    await this.syncProcessStatus({ routeCardNo: entry.routeCardNo })
    await Promise.all([
      cacheInvalidatePattern('production:machine-schedules'),
      cacheInvalidatePattern('production:route-cards'),
      cacheInvalidatePattern('production:route-card-lines'),
    ])
    return { id }
  }

  /* ─────────── FIXTURE DETAIL ─────────── */

  async findAllFixtureDetails(query) {
    const { search, condition, page = 1, limit = 50 } = query
    const where = {}
    if (search) {
      where[Op.or] = [
        { fixtureId: { [Op.iLike]: `%${search}%` } },
        { fixtureName: { [Op.iLike]: `%${search}%` } },
        { linkedPartNumber: { [Op.iLike]: `%${search}%` } },
      ]
    }
    if (condition) where.condition = condition
    const offset = (page - 1) * limit
    const { rows, count } = await FixtureDetail.findAndCountAll({ where, offset, limit: parseInt(limit), order: [['createdAt', 'DESC']] })
    return { data: rows, total: count, page: parseInt(page), limit: parseInt(limit) }
  }

  async createFixtureDetail(data) {
    return FixtureDetail.create(data)
  }

  async findFixtureDetailById(id) {
    const detail = await FixtureDetail.findByPk(id)
    if (!detail) throw new NotFoundError('Fixture Detail')
    return detail
  }

  async updateFixtureDetail(id, data) {
    const detail = await this.findFixtureDetailById(id)
    await detail.update(data)
    return detail
  }

  async deleteFixtureDetail(id) {
    const detail = await this.findFixtureDetailById(id)
    await detail.destroy()
    return { id }
  }

  /* ─────────── BATCH ─────────── */

  async findAllBatches(query) {
    const { search, productId, page = 1, limit = 50 } = query
    const where = {}
    if (search) {
      where[Op.or] = [
        { batchNumber: { [Op.iLike]: `%${search}%` } },
        { productNo: { [Op.iLike]: `%${search}%` } },
        { challanNumber: { [Op.iLike]: `%${search}%` } },
        { heatCode: { [Op.iLike]: `%${search}%` } },
      ]
    }
    if (productId) where.productId = productId
    const offset = (page - 1) * limit
    const { rows, count } = await Batch.findAndCountAll({ where, offset, limit: parseInt(limit), order: [['createdAt', 'DESC']] })
    return { data: rows, total: count, page: parseInt(page), limit: parseInt(limit) }
  }

  async createBatch(data) {
    await this.assertBatchQuantityWithinWorkOrder(data.workOrderId, data.batchQuantity)
    data.unit = await this._canonicalProductUnit(data.productId, data.productNo, data.unit)
    return Batch.create(data)
  }

  async findBatchById(id) {
    const batch = await Batch.findByPk(id)
    if (!batch) throw new NotFoundError('Batch')
    return batch
  }

  /**
   * Batch quantities are planned against the work order quantity. The sum of
   * all (non-deleted) batches for a work order, including the one being saved,
   * must never exceed the work order quantity. Reads work_orders from the
   * shared database (owned by sales-service) without defining a duplicate model.
   */
  async assertBatchQuantityWithinWorkOrder(workOrderId, batchQuantity, excludeBatchId = null) {
    if (!workOrderId) return
    const newQty = Number(batchQuantity)
    if (!Number.isFinite(newQty) || newQty <= 0) return

    const plantScope = getPlantSqlFilter('plant_id')
    const [orders] = await sequelize.query(
      `SELECT quantity FROM work_orders WHERE id = :workOrderId AND deleted_at IS NULL${plantScope.clause} LIMIT 1`,
      { replacements: { workOrderId, ...plantScope.replacements } }
    )
    const workOrderQty = orders[0]?.quantity == null ? null : Number(orders[0].quantity)
    if (workOrderQty == null) return

    let sql = `SELECT COALESCE(SUM(batch_quantity::numeric), 0) AS allocated
               FROM production_batches
               WHERE work_order_id = :workOrderId
                 AND deleted_at IS NULL
                 AND batch_quantity ~ '^[0-9]+([.][0-9]+)?$'${plantScope.clause}`
    const replacements = { workOrderId, ...plantScope.replacements }
    if (excludeBatchId) {
      sql += ' AND id <> :excludeBatchId'
      replacements.excludeBatchId = excludeBatchId
    }
    const [rows] = await sequelize.query(sql, { replacements })
    const allocated = Number(rows[0]?.allocated || 0)

    if (allocated + newQty > workOrderQty) {
      const remaining = Math.max(0, workOrderQty - allocated)
      throw new AppError(
        400,
        `Batch quantity exceeds the work order quantity. Work order quantity is ${workOrderQty}; already allocated ${allocated}; remaining ${remaining}.`
      )
    }
  }

  /**
   * ERP lock: a batch is editable only while its route has not executed.
   * Once any process (route card line) on the batch's route card is Completed,
   * planning data (qty, series, challan, heat code, dates) is frozen — actuals
   * exist against it and editing would desync plan vs. execution.
   */
  async assertBatchRouteNotCompleted(batch, action = 'edit') {
    const rcs = await RouteCard.findAll({
      where: {
        [Op.or]: [
          { batchId: batch.id },
          { workOrderBatchNumber: batch.batchNumber },
        ],
      },
      attributes: ['id', 'routeCardNo'],
      paranoid: true,
    })
    if (!rcs.length) return
    const completedProcesses = await RouteCardLine.count({
      where: {
        routeCardId: { [Op.in]: rcs.map((r) => r.id) },
        status: 'Completed',
      },
      paranoid: true,
    })
    if (completedProcesses > 0) {
      throw new AppError(409, `Route card already started — not able to ${action} this batch.`)
    }
  }

  async updateBatch(id, data) {
    const batch = await this.findBatchById(id)
    await this.assertBatchRouteNotCompleted(batch)
    if (data.productId !== undefined || data.productNo !== undefined || data.unit !== undefined) {
      const productChanged = data.productId !== undefined || data.productNo !== undefined
      data.unit = await this._canonicalProductUnit(
        data.productId ?? batch.productId,
        data.productNo ?? batch.productNo,
        data.unit !== undefined ? data.unit : productChanged ? null : batch.unit
      )
    }
    const workOrderId = data.workOrderId !== undefined ? data.workOrderId : batch.workOrderId
    const batchQuantity = data.batchQuantity !== undefined ? data.batchQuantity : batch.batchQuantity
    await this.assertBatchQuantityWithinWorkOrder(workOrderId, batchQuantity, batch.id)
    await batch.update(data)
    return batch
  }

  async deleteBatch(id) {
    const batch = await this.findBatchById(id)
    await this.assertBatchRouteNotCompleted(batch, 'delete')
    await batch.destroy()
    return { id }
  }

  /* ─────────── TOOL ─────────── */

  async findAllTools(query) {
    const { search, operation, page = 1, limit = 50 } = query
    const where = {}
    if (search) {
      where[Op.or] = [
        { partNumber: { [Op.iLike]: `%${search}%` } },
        { description: { [Op.iLike]: `%${search}%` } },
        { preferredHolder: { [Op.iLike]: `%${search}%` } },
        { operation: { [Op.iLike]: `%${search}%` } },
      ]
    }
    if (operation) where.operation = { [Op.iLike]: `%${operation}%` }
    const offset = (page - 1) * limit
    const { rows, count } = await Tool.findAndCountAll({ where, offset, limit: parseInt(limit), order: [['createdAt', 'DESC']] })
    return { data: rows, total: count, page: parseInt(page), limit: parseInt(limit) }
  }

  async createTool(data) {
    return Tool.create(data)
  }

  async findToolById(id) {
    const tool = await Tool.findByPk(id)
    if (!tool) throw new NotFoundError('Tool')
    return tool
  }

  async updateTool(id, data) {
    const tool = await this.findToolById(id)
    await tool.update(data)
    return tool
  }

  async deleteTool(id) {
    const tool = await this.findToolById(id)
    await tool.destroy()
    return { id }
  }

  async getStats(query) {
    const { from, to } = query
    const dateWhere = {}
    if (from || to) {
      dateWhere.createdAt = {}
      if (from) dateWhere.createdAt[Op.gte] = new Date(from)
      if (to) dateWhere.createdAt[Op.lte] = new Date(new Date(to).getTime() + 24 * 60 * 60 * 1000 - 1)
    }

    const monthGroup = (field) => [
      [sequelize.fn('date_trunc', 'month', sequelize.col(field)), 'month'],
      [sequelize.fn('COUNT', sequelize.col('id')), 'count'],
    ]

    const [rcTotal, rcStatus, rcMonth, msTotal, msStatus, logTotal, logMonth, kpis] = await Promise.all([
      RouteCard.count({ where: dateWhere }),
      RouteCard.findAll({ attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']], where: dateWhere, group: ['status'], raw: true }),
      RouteCard.findAll({ attributes: monthGroup('date_created'), where: dateWhere, group: [sequelize.fn('date_trunc', 'month', sequelize.col('date_created'))], raw: true }),
      MachineSchedule.count({ where: dateWhere }),
      MachineSchedule.findAll({ attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']], where: dateWhere, group: ['status'], raw: true }),
      LogEntry.count({ where: dateWhere }),
      LogEntry.findAll({ attributes: monthGroup('date'), where: dateWhere, group: [sequelize.fn('date_trunc', 'month', sequelize.col('date'))], raw: true }),
      this._getProductionKpis({ from, to }),
    ])

    const byStatus = (rows) => rows.map((r) => ({ status: r.status, count: Number(r.count) }))

    return {
      routeCards: { total: rcTotal, byStatus: byStatus(rcStatus), byMonth: rcMonth },
      machineSchedules: { total: msTotal, byStatus: byStatus(msStatus) },
      logEntries: { total: logTotal, byMonth: logMonth },
      kpis,
    }
  }
}

module.exports = { ProductionService, productionService: new ProductionService() }
