const crypto = require('crypto')
const { generateOtp, LOCAL_FIXED_OTP } = require('../otp')

describe('login OTP generation', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('uses the fixed OTP outside production', () => {
    expect(generateOtp('development')).toBe(LOCAL_FIXED_OTP)
    expect(generateOtp('test')).toBe('282828')
  })

  it('uses a zero-padded six-digit random OTP in production', () => {
    const randomInt = jest.spyOn(crypto, 'randomInt').mockReturnValue(42)
    expect(generateOtp('production')).toBe('000042')
    expect(randomInt).toHaveBeenCalledWith(0, 1000000)
  })
})
