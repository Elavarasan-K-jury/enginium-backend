const cors = require('cors')
const express = require('express')
const helmet = require('helmet')
const morgan = require('morgan')
const { config } = require('./config')
const { errorHandler } = require('./middleware')
const routes = require('./routes')
const { sequelize, NotificationPreference } = require('./models')
const { setInternalApiKey, configurePermissionMiddleware, clampQueryLimits, runServiceMigrations } = require('@aerospace/shared-utils')
const { startConsumer } = require('./services/kafkaConsumer')
const { preferenceDefaults } = require('./events/catalog')
const { seedDefaultRules } = require('./tat/seed')
const { startTatScheduler } = require('./tat/scheduler')
const { seedEmailConfigFromEnv } = require('./utils/seedEmailConfig')

setInternalApiKey(config.internalApiKey)
configurePermissionMiddleware(config.jwt.secret, process.env.AUTH_SERVICE_URL || 'http://localhost:4001')

const app = express()

app.use(cors())
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))
app.use(morgan('dev'))
app.use(express.json({ limit: '2mb' })) // support attachments carry inline data-URL screenshots
app.use(express.urlencoded({ extended: true }))

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'notification-service' }))
app.use(clampQueryLimits)
app.use('/api', routes)
app.use(errorHandler)

const DEFAULT_PREFERENCES = preferenceDefaults()

async function seedDefaults() {
  for (const pref of DEFAULT_PREFERENCES) {
    const existing = await NotificationPreference.findOne({ where: { eventKey: pref.eventKey } })
    if (!existing) {
      await NotificationPreference.create(pref)
    }
  }
}

async function start() {
  try {
    await sequelize.authenticate()
    console.log('PostgreSQL connected')

    await runServiceMigrations(sequelize, 'notification-service', __dirname + '/../migrations')

    await sequelize.sync({ alter: true })
    console.log('Database synced')

    const seededSmtp = await seedEmailConfigFromEnv()
    if (seededSmtp) console.log(`SMTP configuration seeded from env: ${seededSmtp.smtpHost}:${seededSmtp.smtpPort}`)

    await seedDefaults()
    console.log('Default notification preferences seeded')

    const tatRules = await seedDefaultRules()
    if (tatRules.length) console.log(`Default TAT rules seeded: ${tatRules.length}`)

    startConsumer()
    startTatScheduler()

    const onListening = () => {
      console.log(`Notification service running on port ${config.port}`)
    }
    if (process.env.BIND_HOST) app.listen(config.port, process.env.BIND_HOST, onListening)
    else app.listen(config.port, onListening)
  } catch (error) {
    console.error('Failed to start server:', error)
    process.exit(1)
  }
}

start()

module.exports = app
