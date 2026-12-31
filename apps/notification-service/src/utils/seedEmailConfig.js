const { EmailConfig } = require('../models')

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback
  return !['false', '0', 'no', 'off'].includes(String(value).trim().toLowerCase())
}

async function seedEmailConfigFromEnv(env = process.env) {
  const smtpHost = String(env.SMTP_HOST || '').trim()
  const smtpPort = Number.parseInt(env.SMTP_PORT || '587', 10)
  const smtpUser = String(env.SMTP_USER || '').trim()
  const smtpPass = String(env.SMTP_PASS || '').trim()
  const fromEmail = String(env.SMTP_FROM || smtpUser).trim()
  const fromName = String(env.SMTP_FROM_NAME || 'ERP').trim() || 'ERP'

  if (!smtpHost || !Number.isFinite(smtpPort) || !smtpUser || !smtpPass || !fromEmail) return null
  if (/^(your_|change_me)/i.test(smtpPass)) {
    console.warn('[notification] SMTP env seed skipped: SMTP_PASS is still a placeholder')
    return null
  }

  const existing = await EmailConfig.findOne({
    where: { isActive: true },
    order: [['createdAt', 'DESC']],
  })
  if (existing) return null

  const secure = parseBoolean(env.SMTP_SECURE, smtpPort === 465)
  return EmailConfig.create({
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    fromName,
    fromEmail,
    useTls: smtpPort === 465 || !secure,
    isActive: true,
  })
}

module.exports = { seedEmailConfigFromEnv }
