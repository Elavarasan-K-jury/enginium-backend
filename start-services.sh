#!/bin/bash
# Staggered service startup to avoid PostgreSQL lock contention
cd "$(dirname "$0")"

services=(
  "gateway"
  "auth-service"
  "material-service"
  "file-service"
  "sales-service"
  "engineering-service"
  "production-service"
  "maintenance-service"
  "quality-service"
  "settings-service"
  "training-service"
  "notification-service"
)

DESIGN_ENABLED=$(node -e "const { features } = require('./packages/config/src'); process.stdout.write(features.designDevelopment === false ? 'false' : 'true')")
if [ "$DESIGN_ENABLED" = "true" ]; then
  services+=("design-service")
else
  echo "Skipping design-service (MODULE_DESIGN_DEVELOPMENT=false)"
fi

npx pm2 delete all 2>/dev/null
sleep 2

for svc in "${services[@]}"; do
  echo "Starting $svc..."
  npx pm2 start ecosystem.config.js --only "$svc" 2>&1 | grep -E "launched|error"
  sleep 3
done

echo ""
echo "All services started. Checking status in 5s..."
sleep 5
npx pm2 list
npx pm2 save 2>&1
