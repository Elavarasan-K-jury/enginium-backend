const path = require('path')
const { features } = require('./packages/config/src')

const rootDir = __dirname

function serviceApp(name, dir, restartDelay = 5000) {
  return {
    name: `enginium-${name}`,
    cwd: path.join(rootDir, 'apps', dir),
    script: 'src/server.js',
    instances: 1,
    exec_mode: 'fork',
    watch: false,
    autorestart: true,
    restart_delay: restartDelay,
    kill_timeout: 5000,
    time: true,
    merge_logs: true,
    env: {
      NODE_ENV: 'production',
      BIND_HOST: '127.0.0.1',
      NODE_OPTIONS: '--dns-result-order=ipv4first',
    },
  }
}

const apps = [
  serviceApp('gateway', 'gateway', 2000),
  serviceApp('auth-service', 'auth-service'),
  serviceApp('file-service', 'file-service', 8000),
  serviceApp('material-service', 'material-service'),
  serviceApp('sales-service', 'sales-service', 8000),
  serviceApp('engineering-service', 'engineering-service', 8000),
  serviceApp('production-service', 'production-service', 8000),
  serviceApp('maintenance-service', 'maintenance-service', 8000),
  serviceApp('quality-service', 'quality-service', 8000),
  serviceApp('settings-service', 'settings-service', 8000),
  serviceApp('training-service', 'training-service', 8000),
  serviceApp('notification-service', 'notification-service', 8000),
]

if (features?.designDevelopment !== false) {
  apps.push(serviceApp('design-service', 'design-service', 8000))
}

module.exports = { apps }
