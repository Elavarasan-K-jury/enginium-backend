const crypto = require('crypto')

const LOCAL_FIXED_OTP = '282828'

function generateOtp(nodeEnv = process.env.NODE_ENV) {
  if (nodeEnv !== 'production') return LOCAL_FIXED_OTP
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0')
}

module.exports = { generateOtp, LOCAL_FIXED_OTP }
