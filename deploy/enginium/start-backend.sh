#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
PM2_BIN="$SCRIPT_DIR/bin/pm2-enginium"
ECOSYSTEM="$BACKEND_DIR/ecosystem.enginium.config.js"

cd "$BACKEND_DIR"

APPS=(
  enginium-gateway
  enginium-auth-service
  enginium-file-service
  enginium-material-service
  enginium-sales-service
  enginium-engineering-service
  enginium-production-service
  enginium-maintenance-service
  enginium-quality-service
  enginium-settings-service
  enginium-training-service
  enginium-notification-service
)

for app in "${APPS[@]}"; do
  echo "Starting $app..."
  if "$PM2_BIN" describe "$app" >/dev/null 2>&1; then
    "$PM2_BIN" restart "$app" --update-env
  else
    "$PM2_BIN" start "$ECOSYSTEM" --only "$app"
  fi
  sleep 3
done

"$PM2_BIN" save
sleep 2
"$PM2_BIN" list
