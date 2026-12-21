'use strict'

const { runTatEvaluation } = require('./evaluator')

let timer = null
let running = false

async function tick(triggeredBy = 'scheduler') {
  if (running) return
  running = true
  try {
    const result = await runTatEvaluation({ triggeredBy })
    if (!result.skipped) {
      console.log(
        `[TAT] ${result.status}: ${result.rulesEvaluated} rules, ${result.recordsScanned} records, ` +
          `${result.eventsCreated} created, ${result.eventsSent} sent, ${result.eventsResolved} resolved`
      )
    }
  } catch (err) {
    console.error('[TAT] Scheduler run failed:', err.message)
  } finally {
    running = false
  }
}

function startTatScheduler() {
  if (process.env.TAT_SCHEDULER_ENABLED === 'false') {
    console.log('[TAT] Scheduler disabled via TAT_SCHEDULER_ENABLED=false')
    return
  }
  const minutes = Math.max(1, Number(process.env.TAT_SCHEDULER_INTERVAL_MINUTES) || 5)
  timer = setInterval(() => tick(), minutes * 60 * 1000)
  if (timer.unref) timer.unref()
  const initial = setTimeout(() => tick(), 10 * 1000)
  if (initial.unref) initial.unref()
  console.log(`[TAT] Scheduler started (every ${minutes} minute${minutes === 1 ? '' : 's'})`)
}

function stopTatScheduler() {
  if (timer) clearInterval(timer)
  timer = null
}

module.exports = { startTatScheduler, stopTatScheduler, tick }
