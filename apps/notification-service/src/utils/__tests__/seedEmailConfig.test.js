jest.mock('../../models', () => ({
  EmailConfig: { findOne: jest.fn(), create: jest.fn() },
}))

const { EmailConfig } = require('../../models')
const { seedEmailConfigFromEnv } = require('../seedEmailConfig')

const env = {
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_USER: 'drishtam.com@gmail.com',
  SMTP_PASS: 'abcdefghijklmnop',
  SMTP_FROM: 'drishtam.com@gmail.com',
  SMTP_FROM_NAME: 'Drishtam',
}

describe('seedEmailConfigFromEnv', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    EmailConfig.findOne.mockResolvedValue(null)
    EmailConfig.create.mockImplementation((data) => Promise.resolve({ id: 'smtp-1', ...data }))
  })

  it('creates the active SMTP config from env when none exists', async () => {
    const result = await seedEmailConfigFromEnv(env)

    expect(EmailConfig.create).toHaveBeenCalledWith({
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: 'drishtam.com@gmail.com',
      smtpPass: 'abcdefghijklmnop',
      fromName: 'Drishtam',
      fromEmail: 'drishtam.com@gmail.com',
      useTls: true,
      isActive: true,
    })
    expect(result.id).toBe('smtp-1')
  })

  it('does not overwrite an existing active SMTP config', async () => {
    EmailConfig.findOne.mockResolvedValue({ id: 'existing' })

    const result = await seedEmailConfigFromEnv(env)

    expect(result).toBeNull()
    expect(EmailConfig.create).not.toHaveBeenCalled()
  })

  it('skips placeholder or incomplete credentials', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})

    expect(await seedEmailConfigFromEnv({ ...env, SMTP_PASS: 'YOUR_GOOGLE_APP_PASSWORD' })).toBeNull()
    expect(await seedEmailConfigFromEnv({ ...env, SMTP_PASS: '' })).toBeNull()
    expect(EmailConfig.findOne).not.toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})
