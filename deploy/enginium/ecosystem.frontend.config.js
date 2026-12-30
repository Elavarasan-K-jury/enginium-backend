const path = require('path')

const rootDir = '/root/Enginium/frontend'

module.exports = {
  apps: [
    {
      name: 'enginium-frontend',
      cwd: rootDir,
      script: path.join(rootDir, 'node_modules/next/dist/bin/next'),
      args: 'start -H 127.0.0.1 -p 3200',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      autorestart: true,
      restart_delay: 3000,
      kill_timeout: 5000,
      time: true,
      merge_logs: true,
      env: {
        NODE_ENV: 'production',
        PORT: '3200',
        MC_PROXY_TARGET: 'http://127.0.0.1:5200',
      },
    },
  ],
}
