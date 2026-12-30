#!/usr/bin/env bash
set -euo pipefail

ENG_ROOT="${ENGINIUM_ROOT:-/root/Enginium}"
PM2_BIN="$ENG_ROOT/backend/deploy/enginium/bin/pm2-enginium"
FRONTEND_DIR="$ENG_ROOT/frontend"

cd "$FRONTEND_DIR"

if "$PM2_BIN" describe enginium-frontend >/dev/null 2>&1; then
  "$PM2_BIN" restart enginium-frontend --update-env
else
  "$PM2_BIN" start "$ENG_ROOT/backend/deploy/enginium/ecosystem.frontend.config.js"
fi

"$PM2_BIN" save
"$PM2_BIN" list
