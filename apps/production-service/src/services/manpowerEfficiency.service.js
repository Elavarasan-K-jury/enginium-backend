const { Op } = require('sequelize')
const { sequelize, LogEntry, RouteCard, RouteCardLine, Batch } = require('../models')
const { AppError, NotFoundError, getPlantSqlFilter } = require('@aerospace/shared-utils')

const text = (value) => String(value ?? '').trim()
const keyOf = (value) => text(value).toLowerCase()
const numOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
const round = (value, digits = 2) => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null
  const factor = 10 ** digits
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor
}
const plain = (row) => (row && typeof row.toJSON === 'function' ? row.toJSON() : { ...(row || {}) })
const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text(value))

class ManpowerEfficiencyService {
  _toDateOnly(value) {
    if (!value) return null
    const raw = typeof value === 'string' ? value.slice(0, 10) : new Date(value).toISOString().slice(0, 10)
    return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null
  }

  _timeSeconds(value) {
    const match = text(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
    if (!match) return null
    const hours = Number(match[1])
    const minutes = Number(match[2])
    const seconds = Number(match[3] || 0)
    if (hours > 23 || minutes > 59 || seconds > 59) return null
    return hours * 3600 + minutes * 60 + seconds
  }

  _legacyDurationMinutes(log) {
    const stored = numOrNull(log.durationMinutes)
    if (stored !== null && stored > 0) return stored
    const startDay = this._toDateOnly(log.date)
    const startSeconds = this._timeSeconds(log.startTime)
    const endSeconds = this._timeSeconds(log.endTime)
    if (!startDay || startSeconds === null || endSeconds === null) return 0
    const endDay = this._toDateOnly(log.endDate) || startDay
    const startMs = Date.parse(`${startDay}T00:00:00.000Z`) + startSeconds * 1000
    const endMs = Date.parse(`${endDay}T00:00:00.000Z`) + endSeconds * 1000
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0
    let diffMs = endMs - startMs
    if (diffMs < 0) diffMs += 24 * 60 * 60 * 1000
    return diffMs > 0 ? Math.round(diffMs / 60000) : 0
  }

  _normalizeDateFilter(value, label) {
    const raw = text(value)
    if (!raw) return null
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00.000Z`))) {
      throw new AppError(400, `${label} must be a valid YYYY-MM-DD date`)
    }
    return raw
  }

  _filters(query = {}) {
    const from = this._normalizeDateFilter(query.from, 'From date')
    const to = this._normalizeDateFilter(query.to, 'To date')
    if (from && to && from > to) throw new AppError(400, 'From date cannot be after To date')
    return { from, to }
  }

  _coverageFor(actualMinutes, coveredActualMinutes) {
    if (!(actualMinutes > 0)) return { coverage: 'none', coverageLabel: 'Missing standard' }
    if (coveredActualMinutes >= actualMinutes - 0.0001) return { coverage: 'full', coverageLabel: 'Covered' }
    if (coveredActualMinutes > 0) return { coverage: 'partial', coverageLabel: 'Partial coverage' }
    return { coverage: 'none', coverageLabel: 'Missing standard' }
  }

  _efficiency(standardMinutes, coveredActualMinutes) {
    if (standardMinutes === null || standardMinutes === undefined || !(coveredActualMinutes > 0)) return null
    return round((standardMinutes / coveredActualMinutes) * 100, 2)
  }

  _goodQty(log) {
    const produced = Number(log.quantityProduced) || 0
    const qaComplete = Boolean(text(log.qaBy))
    if (!qaComplete) return produced
    const accepted = numOrNull(log.acceptedQty)
    if (accepted !== null) return accepted
    const rejected = numOrNull(log.quantityRejected)
    return rejected !== null ? Math.max(produced - rejected, 0) : produced
  }

  _operatorKey(log) {
    return log.operatorUserId ? `user:${log.operatorUserId}` : `legacy:${keyOf(log.operatorName) || 'unknown'}`
  }

  async _loadTree(query = {}) {
    const { from, to } = this._filters(query)
    const logWhere = {}
    if (from || to) {
      logWhere.date = {}
      if (from) logWhere.date[Op.gte] = from
      if (to) logWhere.date[Op.lte] = to
    }

    const logRows = await LogEntry.findAll({
      where: logWhere,
      order: [['date', 'ASC'], ['startTime', 'ASC'], ['createdAt', 'ASC']],
    })
    if (!logRows.length) return []

    const routeCardNos = [...new Set(logRows.map((l) => text(l.routeCardNo)).filter(Boolean))]
    const routeCards = routeCardNos.length
      ? (await RouteCard.findAll({ where: { routeCardNo: { [Op.in]: routeCardNos } } })).map(plain)
      : []
    const cardIds = routeCards.map((card) => card.id)
    const routeCardLines = cardIds.length
      ? (await RouteCardLine.findAll({
          where: { routeCardId: { [Op.in]: cardIds } },
          order: [['sequenceNo', 'ASC']],
        })).map(plain)
      : []

    const batchIds = [...new Set(routeCards.map((card) => card.batchId).filter(Boolean))]
    const batches = batchIds.length
      ? (await Batch.findAll({ where: { id: { [Op.in]: batchIds } } })).map(plain)
      : []

    const workOrderIds = [...new Set(routeCards.map((card) => text(card.workOrderId)).filter(isUuid))]
    let workOrders = []
    if (workOrderIds.length) {
      const plantScope = getPlantSqlFilter('plant_id')
      const [rows] = await sequelize.query(
        `SELECT id,
                customer_order_number AS "customerOrderNo",
                part_number_name AS "partNumberName",
                work_order_batch_number AS "workOrderBatchNumber",
                quantity
         FROM work_orders
         WHERE id IN (:workOrderIds) AND deleted_at IS NULL${plantScope.clause}`,
        { replacements: { workOrderIds, ...plantScope.replacements } }
      )
      workOrders = rows || []
    }

    const built = this._buildTree({
      logs: logRows.map(plain),
      routeCards,
      routeCardLines,
      batches,
      workOrders,
    })
    this._annotateWorkOrderNumbers(built, workOrders, routeCards)
    return built
  }

  _resolveRouteCardLine(log, card, lines) {
    if (!card) return null
    if (log.routeCardLineId) {
      return lines.find((line) => String(line.id) === String(log.routeCardLineId)) || null
    }
    const operation = keyOf(log.operationDetail)
    if (!operation) return null
    const matches = lines.filter((line) => keyOf(line.operationDetail) === operation)
    return matches.length === 1 ? matches[0] : null
  }

  _buildTree({ logs, routeCards, routeCardLines, batches, workOrders }) {
    const cardByNo = new Map(routeCards.map((card) => [keyOf(card.routeCardNo), card]))
    const linesByCard = new Map()
    for (const line of routeCardLines) {
      const key = String(line.routeCardId)
      if (!linesByCard.has(key)) linesByCard.set(key, [])
      linesByCard.get(key).push(line)
    }
    const batchById = new Map(batches.map((batch) => [String(batch.id), batch]))
    const workOrderById = new Map(workOrders.map((row) => [String(row.id), row]))
    const buckets = new Map()

    for (const log of logs) {
      const routeCardNo = text(log.routeCardNo)
      const realCard = cardByNo.get(keyOf(routeCardNo)) || null
      const lines = realCard ? (linesByCard.get(String(realCard.id)) || []) : []
      const line = this._resolveRouteCardLine(log, realCard, lines)
      const card = realCard || {
        id: `missing:${routeCardNo || 'unknown'}`,
        routeCardNo: routeCardNo || 'Unknown Route Card',
        workOrderId: '',
        batchId: null,
        workOrderBatchNumber: '',
        partNumberName: null,
        missing: true,
      }
      const workOrderId = text(card.workOrderId)
      const woKey = workOrderId ? `wo:${workOrderId}` : `unlinked-card:${routeCardNo || card.id}`
      if (!buckets.has(woKey)) {
        buckets.set(woKey, {
          key: woKey,
          workOrderId: workOrderId || null,
          cards: new Map(),
          logs: [],
        })
      }
      const bucket = buckets.get(woKey)
      const batchKey = card.batchId
        ? `id:${card.batchId}`
        : realCard
          ? `label:${text(card.workOrderBatchNumber) || 'unbatched'}`
          : 'unlinked'
      const cardKey = String(card.id)
      if (!bucket.cards.has(cardKey)) {
        bucket.cards.set(cardKey, { card, batchKey, logs: [] })
      }
      bucket.cards.get(cardKey).logs.push({
        ...log,
        _line: line,
        _durationMinutes: this._legacyDurationMinutes(log),
        _goodQty: this._goodQty(log),
        _qaComplete: Boolean(text(log.qaBy)),
      })
      bucket.logs.push(log)
    }

    const workOrdersOut = []
    for (const bucket of buckets.values()) {
      const firstCard = bucket.cards.values().next().value?.card || null
      const woInfo = bucket.workOrderId ? workOrderById.get(bucket.workOrderId) : null
      const workOrder = {
        id: bucket.workOrderId || bucket.key,
        workOrderId: bucket.workOrderId,
        workOrderNo: text(woInfo?.workOrderBatchNumber) || text(firstCard?.workOrderBatchNumber) || bucket.workOrderId || text(firstCard?.routeCardNo) || 'Unlinked work',
        workOrderBatchNumber: text(woInfo?.workOrderBatchNumber) || text(firstCard?.workOrderBatchNumber) || null,
        customerOrderNo: text(woInfo?.customerOrderNo) || null,
        partNumberName: text(woInfo?.partNumberName) || text(firstCard?.partNumberName) || null,
        quantity: numOrNull(woInfo?.quantity),
        batches: [],
        routeCardCount: 0,
        batchCount: 0,
        logCount: 0,
        actualMinutes: 0,
        coveredActualMinutes: 0,
        earnedStandardMinutes: null,
        efficiencyPercent: null,
        provisional: false,
        coverage: 'none',
        coverageLabel: 'Missing standard',
        lastWorkDate: null,
        operatorCount: 0,
        routeCardNos: [],
        _operatorKeys: new Set(),
      }

      const batchMap = new Map()
      for (const cardEntry of bucket.cards.values()) {
        const card = cardEntry.card
        const cardBatch = card.batchId ? batchById.get(String(card.batchId)) : null
        const batchKey = cardEntry.batchKey
        if (!batchMap.has(batchKey)) {
          batchMap.set(batchKey, {
            id: cardBatch?.id || null,
            batchNumber: text(cardBatch?.batchNumber) || text(card.workOrderBatchNumber) || (card.missing ? 'Unlinked logs' : 'Unbatched'),
            cards: [],
            actualMinutes: 0,
            coveredActualMinutes: 0,
            earnedStandardMinutes: null,
            efficiencyPercent: null,
            provisional: false,
            logCount: 0,
            routeCardCount: 0,
          })
        }
        const cardMetrics = this._buildRouteCard(card, cardEntry.logs)
        cardMetrics.batchKey = batchKey
        cardMetrics.batchNumber = batchMap.get(batchKey).batchNumber
        const batch = batchMap.get(batchKey)
        batch.cards.push(cardMetrics)
        batch.actualMinutes += cardMetrics.actualMinutes
        batch.coveredActualMinutes += cardMetrics.coveredActualMinutes
        batch.earnedStandardMinutes = (batch.earnedStandardMinutes || 0) + (cardMetrics.earnedStandardMinutes || 0)
        batch.provisional = batch.provisional || cardMetrics.provisional
        batch.logCount += cardMetrics.logCount
        batch.routeCardCount += 1
        for (const op of cardMetrics.operations) {
          for (const operator of op.operators) workOrder._operatorKeys.add(this._operatorRowKey(operator))
        }
        for (const operator of cardMetrics.unlinkedOperators) workOrder._operatorKeys.add(this._operatorRowKey(operator))

        workOrder.actualMinutes += cardMetrics.actualMinutes
        workOrder.coveredActualMinutes += cardMetrics.coveredActualMinutes
        workOrder.earnedStandardMinutes = (workOrder.earnedStandardMinutes || 0) + (cardMetrics.earnedStandardMinutes || 0)
        workOrder.provisional = workOrder.provisional || cardMetrics.provisional
        workOrder.logCount += cardMetrics.logCount
        workOrder.routeCardCount += 1
        workOrder.routeCardNos.push(cardMetrics.routeCardNo)
        for (const log of cardEntry.logs) {
          const date = this._toDateOnly(log.date)
          if (date && (!workOrder.lastWorkDate || date > workOrder.lastWorkDate)) workOrder.lastWorkDate = date
        }
      }

      workOrder.batches = [...batchMap.values()]
        .map((batch) => {
          batch.cards.sort((a, b) => text(a.routeCardNo).localeCompare(text(b.routeCardNo)))
          const coverage = this._coverageFor(batch.actualMinutes, batch.coveredActualMinutes)
          return {
            ...batch,
            standardMinutes: batch.coveredActualMinutes > 0 ? round(batch.earnedStandardMinutes, 4) : null,
            earnedStandardMinutes: batch.coveredActualMinutes > 0 ? round(batch.earnedStandardMinutes, 4) : null,
            efficiencyPercent: this._efficiency(batch.earnedStandardMinutes, batch.coveredActualMinutes),
            ...coverage,
          }
        })
        .sort((a, b) => text(a.batchNumber).localeCompare(text(b.batchNumber)))
      workOrder.batchCount = workOrder.batches.length
      workOrder.operatorCount = workOrder._operatorKeys.size
      workOrder.routeCardNos = [...new Set(workOrder.routeCardNos)].sort()
      workOrder.standardMinutes = workOrder.coveredActualMinutes > 0 ? round(workOrder.earnedStandardMinutes, 4) : null
      workOrder.earnedStandardMinutes = workOrder.coveredActualMinutes > 0 ? round(workOrder.earnedStandardMinutes, 4) : null
      workOrder.efficiencyPercent = this._efficiency(workOrder.earnedStandardMinutes, workOrder.coveredActualMinutes)
      Object.assign(workOrder, this._coverageFor(workOrder.actualMinutes, workOrder.coveredActualMinutes))
      delete workOrder._operatorKeys
      workOrdersOut.push(workOrder)
    }

    return workOrdersOut.sort((a, b) => text(b.lastWorkDate).localeCompare(text(a.lastWorkDate)) || text(a.workOrderNo).localeCompare(text(b.workOrderNo)))
  }

  _operatorRowKey(operator) {
    return operator.operatorUserId ? `user:${operator.operatorUserId}` : `legacy:${keyOf(operator.operatorName) || 'unknown'}`
  }

  _buildRouteCard(card, cardLogs) {
    const opMap = new Map()
    const unlinkedMap = new Map()
    let actualMinutes = 0
    let coveredActualMinutes = 0
    let earnedStandardMinutes = 0
    let provisional = false

    for (const log of cardLogs) {
      const duration = log._durationMinutes
      actualMinutes += duration
      if (!log._qaComplete) provisional = true
      const operatorKey = this._operatorKey(log)
      const targetMap = log._line ? opMap : unlinkedMap
      let opEntry = targetMap.get(log._line ? String(log._line.id) : operatorKey)
      if (!opEntry) {
        if (log._line) {
          const standardSetupMinutes = numOrNull(log._line.standardSetupMinutes)
          const standardCycleMinutes = numOrNull(log._line.standardCycleMinutes)
          opEntry = {
            line: log._line,
            logs: [],
            operators: new Map(),
            standardSetupMinutes,
            standardCycleMinutes,
            standardAvailable: standardSetupMinutes !== null && standardCycleMinutes !== null,
            actualMinutes: 0,
            goodQty: 0,
            provisional: false,
            earnedStandardMinutes: 0,
          }
          opMap.set(String(log._line.id), opEntry)
        } else {
          opEntry = {
            operatorName: text(log.operatorName) || 'Unknown operator',
            operatorUserId: log.operatorUserId || null,
            logs: [],
            actualMinutes: 0,
            provisional: false,
          }
          unlinkedMap.set(operatorKey, opEntry)
        }
      }
      opEntry.logs.push(log)
      if (log._line) {
        opEntry.actualMinutes += duration
        opEntry.goodQty += log._goodQty
        opEntry.provisional = opEntry.provisional || !log._qaComplete
        if (!opEntry.operators.has(operatorKey)) {
          opEntry.operators.set(operatorKey, {
            operatorUserId: log.operatorUserId || null,
            operatorName: text(log.operatorName) || 'Unknown operator',
            actualMinutes: 0,
            logCount: 0,
            provisional: false,
          })
        }
        const operator = opEntry.operators.get(operatorKey)
        operator.actualMinutes += duration
        operator.logCount += 1
        operator.provisional = operator.provisional || !log._qaComplete
      } else {
        opEntry.actualMinutes += duration
        opEntry.provisional = opEntry.provisional || !log._qaComplete
      }
    }

    const operations = [...opMap.values()]
      .map((op) => {
        const earnedStandardMinutes = op.standardAvailable
          ? op.standardSetupMinutes + op.goodQty * op.standardCycleMinutes
          : null
        const covered = op.standardAvailable ? op.actualMinutes : 0
        const operators = [...op.operators.values()].map((operator) => {
          const allocated = op.standardAvailable && op.actualMinutes > 0
            ? earnedStandardMinutes * (operator.actualMinutes / op.actualMinutes)
            : null
          return {
            operatorUserId: operator.operatorUserId,
            operatorName: operator.operatorName,
            linked: Boolean(operator.operatorUserId),
            actualMinutes: operator.actualMinutes,
            coveredActualMinutes: op.standardAvailable ? operator.actualMinutes : 0,
            allocatedStandardMinutes: allocated,
            provisional: operator.provisional,
            logCount: operator.logCount,
          }
        }).sort((a, b) => b.actualMinutes - a.actualMinutes || a.operatorName.localeCompare(b.operatorName))
        const standardAvailable = op.standardAvailable && op.actualMinutes > 0
        const coverage = this._coverageFor(op.actualMinutes, covered)
        return {
          routeCardLineId: op.line.id,
          sequenceNo: op.line.sequenceNo,
          operationDetail: text(op.line.operationDetail) || text(op.logs[0]?.operationDetail) || '',
          standardSetupMinutes: op.standardSetupMinutes,
          standardCycleMinutes: op.standardCycleMinutes,
          standardAvailable,
          goodQty: op.goodQty,
          actualMinutes: op.actualMinutes,
          coveredActualMinutes: covered,
          earnedStandardMinutes: standardAvailable ? earnedStandardMinutes : null,
          standardMinutes: standardAvailable ? round(earnedStandardMinutes, 4) : null,
          efficiencyPercent: standardAvailable ? this._efficiency(earnedStandardMinutes, covered) : null,
          provisional: op.provisional,
          coverage: coverage.coverage,
          coverageLabel: coverage.coverageLabel,
          logCount: op.logs.length,
          operators,
        }
      })
      .sort((a, b) => Number(a.sequenceNo || 0) - Number(b.sequenceNo || 0) || a.operationDetail.localeCompare(b.operationDetail))

    for (const op of operations) {
      coveredActualMinutes += op.coveredActualMinutes
      earnedStandardMinutes += op.earnedStandardMinutes || 0
    }

    const unlinkedOperators = [...unlinkedMap.values()].map((entry) => ({
      operatorUserId: entry.operatorUserId,
      operatorName: entry.operatorName,
      linked: Boolean(entry.operatorUserId),
      actualMinutes: entry.actualMinutes,
      coveredActualMinutes: 0,
      allocatedStandardMinutes: null,
      provisional: entry.provisional,
      logCount: entry.logs.length,
    })).sort((a, b) => b.actualMinutes - a.actualMinutes || a.operatorName.localeCompare(b.operatorName))
    const unlinkedActualMinutes = unlinkedOperators.reduce((sum, operator) => sum + operator.actualMinutes, 0)
    const coverage = this._coverageFor(actualMinutes, coveredActualMinutes)
    return {
      routeCardId: card.id,
      routeCardNo: card.routeCardNo,
      productId: card.productId || null,
      partNumberName: card.partNumberName || null,
      missingRouteCard: Boolean(card.missing),
      actualMinutes,
      coveredActualMinutes,
      unlinkedActualMinutes,
      earnedStandardMinutes: coveredActualMinutes > 0 ? earnedStandardMinutes : null,
      standardMinutes: coveredActualMinutes > 0 ? round(earnedStandardMinutes, 4) : null,
      efficiencyPercent: this._efficiency(earnedStandardMinutes, coveredActualMinutes),
      provisional,
      logCount: cardLogs.length,
      ...coverage,
      operations,
      unlinkedOperators,
    }
  }

  _annotateWorkOrderNumbers(workOrders) {
    for (const workOrder of workOrders) {
      for (const batch of workOrder.batches) {
        for (const card of batch.cards) {
          card.workOrderId = workOrder.workOrderId
          card.workOrderNo = workOrder.workOrderNo
        }
      }
    }
  }

  _workOrderSearchText(workOrder) {
    const parts = [
      workOrder.workOrderId,
      workOrder.workOrderNo,
      workOrder.workOrderBatchNumber,
      workOrder.customerOrderNo,
      workOrder.partNumberName,
      ...(workOrder.routeCardNos || []),
    ]
    for (const batch of workOrder.batches || []) {
      parts.push(batch.batchNumber)
      for (const card of batch.cards || []) {
        parts.push(card.routeCardNo)
        for (const op of card.operations || []) {
          parts.push(op.operationDetail)
          for (const operator of op.operators || []) parts.push(operator.operatorName)
        }
        for (const operator of card.unlinkedOperators || []) parts.push(operator.operatorName)
      }
    }
    return parts.filter(Boolean).map((part) => text(part).toLowerCase()).join(' ')
  }

  _summarize(workOrders) {
    const actualMinutes = workOrders.reduce((sum, wo) => sum + wo.actualMinutes, 0)
    const coveredActualMinutes = workOrders.reduce((sum, wo) => sum + wo.coveredActualMinutes, 0)
    const earnedStandardMinutes = workOrders.reduce((sum, wo) => sum + (wo.earnedStandardMinutes || 0), 0)
    const coverage = this._coverageFor(actualMinutes, coveredActualMinutes)
    const operatorKeys = new Set()
    for (const wo of workOrders) {
      for (const batch of wo.batches) {
        for (const card of batch.cards) {
          for (const op of card.operations) {
            for (const operator of op.operators) operatorKeys.add(this._operatorRowKey(operator))
          }
          for (const operator of card.unlinkedOperators) operatorKeys.add(this._operatorRowKey(operator))
        }
      }
    }
    const threshold = 0.0001
    const statusCounts = { covered: 0, partial: 0, missing: 0 }
    for (const wo of workOrders) {
      if (wo.actualMinutes <= 0) statusCounts.missing += 1
      else if (wo.coveredActualMinutes >= wo.actualMinutes - threshold) statusCounts.covered += 1
      else if (wo.coveredActualMinutes > 0) statusCounts.partial += 1
      else statusCounts.missing += 1
    }
    return {
      hasData: workOrders.length > 0 && actualMinutes > 0,
      workOrderCount: workOrders.length,
      routeCardCount: workOrders.reduce((sum, wo) => sum + wo.routeCardCount, 0),
      batchCount: workOrders.reduce((sum, wo) => sum + wo.batchCount, 0),
      operatorCount: operatorKeys.size,
      activeOperatorCount: operatorKeys.size,
      actualMinutes: round(actualMinutes, 2),
      coveredActualMinutes: round(coveredActualMinutes, 2),
      standardMinutes: coveredActualMinutes > 0 ? round(earnedStandardMinutes, 4) : null,
      earnedStandardMinutes: coveredActualMinutes > 0 ? round(earnedStandardMinutes, 4) : null,
      efficiencyPercent: this._efficiency(earnedStandardMinutes, coveredActualMinutes),
      actualHours: round(actualMinutes / 60, 2),
      coveredActualHours: round(coveredActualMinutes / 60, 2),
      earnedStandardHours: coveredActualMinutes > 0 ? round(earnedStandardMinutes / 60, 2) : null,
      provisional: workOrders.some((wo) => wo.provisional),
      ...coverage,
      statusCounts,
      workOrderStatus: {
        covered: statusCounts.covered,
        partial: statusCounts.partial,
        missing: statusCounts.missing,
      },
    }
  }

  _stripWorkOrder(workOrder) {
    const { batches, ...summary } = workOrder
    return {
      ...summary,
      batchNumbers: batches.map((batch) => batch.batchNumber),
    }
  }

  _collectPeople(workOrders) {
    const people = new Map()
    const add = (operator, context) => {
      const key = this._operatorRowKey(operator)
      if (!people.has(key)) {
        people.set(key, {
          id: key,
          operatorUserId: operator.operatorUserId || null,
          operatorName: operator.operatorName || 'Unknown operator',
          linked: Boolean(operator.operatorUserId),
          unlinked: !operator.operatorUserId,
          actualMinutes: 0,
          coveredActualMinutes: 0,
          allocatedStandardMinutes: 0,
          provisional: false,
          logCount: 0,
          workOrderIds: new Set(),
          workOrderNos: new Set(),
          routeCardNos: new Set(),
          operationNames: new Set(),
        })
      }
      const row = people.get(key)
      row.actualMinutes += operator.actualMinutes
      row.coveredActualMinutes += operator.coveredActualMinutes || 0
      row.allocatedStandardMinutes += operator.allocatedStandardMinutes || 0
      row.provisional = row.provisional || operator.provisional
      row.logCount += operator.logCount
      if (context.workOrderId) row.workOrderIds.add(context.workOrderId)
      row.workOrderNos.add(context.workOrderNo)
      if (context.routeCardNo) row.routeCardNos.add(context.routeCardNo)
      if (context.operationDetail) row.operationNames.add(context.operationDetail)
    }

    for (const workOrder of workOrders) {
      for (const batch of workOrder.batches) {
        for (const card of batch.cards) {
          for (const op of card.operations) {
            for (const operator of op.operators) {
              add(operator, {
                workOrderId: workOrder.workOrderId,
                workOrderNo: workOrder.workOrderNo,
                routeCardNo: card.routeCardNo,
                operationDetail: op.operationDetail,
              })
            }
          }
          for (const operator of card.unlinkedOperators) {
            add(operator, {
              workOrderId: workOrder.workOrderId,
              workOrderNo: workOrder.workOrderNo,
              routeCardNo: card.routeCardNo,
              operationDetail: null,
            })
          }
        }
      }
    }

    return [...people.values()].map((row) => {
      const standardMinutes = row.coveredActualMinutes > 0 ? row.allocatedStandardMinutes : null
      const coverage = this._coverageFor(row.actualMinutes, row.coveredActualMinutes)
      return {
        id: row.id,
        operatorUserId: row.operatorUserId,
        operatorName: row.operatorName,
        linked: row.linked,
        unlinked: row.unlinked,
        actualMinutes: round(row.actualMinutes, 2),
        coveredActualMinutes: round(row.coveredActualMinutes, 2),
        standardMinutes: standardMinutes === null ? null : round(standardMinutes, 4),
        allocatedStandardMinutes: standardMinutes === null ? null : round(standardMinutes, 4),
        efficiencyPercent: this._efficiency(standardMinutes, row.coveredActualMinutes),
        provisional: row.provisional,
        coverage: coverage.coverage,
        coverageLabel: coverage.coverageLabel,
        logCount: row.logCount,
        workOrderCount: row.workOrderIds.size,
        workOrderIds: [...row.workOrderIds],
        workOrderNos: [...row.workOrderNos].filter(Boolean),
        routeCardNos: [...row.routeCardNos].filter(Boolean),
        operationCount: row.operationNames.size,
      }
    }).sort((a, b) => b.actualMinutes - a.actualMinutes || a.operatorName.localeCompare(b.operatorName))
  }

  _paginate(rows, query = {}, defaultLimit = 10) {
    const parsedPage = parseInt(query.page, 10)
    const parsedLimit = parseInt(query.limit, 10)
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : defaultLimit
    const total = rows.length
    const start = (page - 1) * limit
    return { data: rows.slice(start, start + limit), total, page, limit }
  }

  async getSummary(query = {}) {
    const built = await this._loadTree(query)
    const { from, to } = this._filters(query)
    return {
      generatedAt: new Date().toISOString(),
      filters: { from, to },
      summary: this._summarize(built),
    }
  }

  async getWorkOrders(query = {}) {
    const built = await this._loadTree(query)
    const search = text(query.search).toLowerCase()
    const filtered = search ? built.filter((workOrder) => this._workOrderSearchText(workOrder).includes(search)) : built
    const page = this._paginate(filtered.map((workOrder) => this._stripWorkOrder(workOrder)), query, 10)
    return { ...page, summary: this._summarize(filtered) }
  }

  async getBreakdown(query = {}) {
    const workOrderId = text(query.workOrderId)
    if (!workOrderId) throw new AppError(400, 'workOrderId is required')
    const built = await this._loadTree(query)
    const workOrder = built.find((row) => String(row.id) === workOrderId || String(row.workOrderId) === workOrderId)
    if (!workOrder) throw new NotFoundError('Work Order')
    return workOrder
  }

  async getByPerson(query = {}) {
    const built = await this._loadTree(query)
    const people = this._collectPeople(built)
    const search = text(query.search).toLowerCase()
    const filtered = search
      ? people.filter((person) => [
          person.operatorName,
          person.operatorUserId,
          ...(person.routeCardNos || []),
          ...(person.workOrderNos || []),
        ].filter(Boolean).some((value) => text(value).toLowerCase().includes(search)))
      : people
    const page = this._paginate(filtered, query, 50)
    const totalActual = filtered.reduce((sum, person) => sum + person.actualMinutes, 0)
    const totalCovered = filtered.reduce((sum, person) => sum + person.coveredActualMinutes, 0)
    const totalStandard = filtered.reduce((sum, person) => sum + (person.standardMinutes || 0), 0)
    return {
      ...page,
      summary: {
        peopleCount: filtered.length,
        actualMinutes: round(totalActual, 2),
        coveredActualMinutes: round(totalCovered, 2),
        standardMinutes: totalCovered > 0 ? round(totalStandard, 4) : null,
        efficiencyPercent: this._efficiency(totalStandard, totalCovered),
        provisional: filtered.some((person) => person.provisional),
        unlinkedCount: filtered.filter((person) => person.unlinked).length,
      },
    }
  }
}

module.exports = { ManpowerEfficiencyService, manpowerEfficiencyService: new ManpowerEfficiencyService() }
