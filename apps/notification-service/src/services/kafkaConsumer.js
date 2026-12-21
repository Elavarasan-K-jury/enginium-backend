'use strict'

const { dispatchTopic } = require('./notification.service')
const { NOTIFICATION_TOPICS, getDefinitionByTopic } = require('../events/catalog')

const EVENT_MAP = Object.fromEntries(
  NOTIFICATION_TOPICS.map((topic) => [topic, getDefinitionByTopic(topic)?.eventKey])
)

async function startConsumer() {
  try {
    if (!NOTIFICATION_TOPICS.length) {
      console.log('[Notification] No Kafka notification topics configured; HTTP-only mode')
      return null
    }

    const { Kafka } = require('kafkajs')
    const broker = process.env.KAFKA_BROKER || 'localhost:9092'
    const clientId = process.env.KAFKA_CLIENT_ID || 'aerospace-erp'

    const kafka = new Kafka({
      clientId: clientId + '-notification-consumer',
      brokers: broker.split(','),
      retry: { retries: 3, initialRetryTime: 200 },
      connectionTimeout: 5000,
    })

    const consumer = kafka.consumer({ groupId: 'notification-service-group' })
    await consumer.connect()
    console.log('[Notification] Kafka consumer connected')

    await consumer.subscribe({ topics: NOTIFICATION_TOPICS, fromBeginning: false })

    await consumer.run({
      eachMessage: async ({ topic, message }) => {
        try {
          const event = JSON.parse(message.value.toString())
          console.log(`[Notification] Received ${topic}`)
          await dispatchTopic(topic, event.data || event)
        } catch (err) {
          console.warn(`[Notification] Failed to process message on ${topic}:`, err.message)
        }
      },
    })

    return consumer
  } catch (err) {
    console.warn('[Notification] Kafka consumer failed to start:', err.message)
    console.log('[Notification] Will operate in HTTP-only mode (no event-driven notifications)')
    return null
  }
}

module.exports = { startConsumer, EVENT_MAP, NOTIFICATION_TOPICS }
