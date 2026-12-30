# Enginium Server Deployment Runbook

Last updated: 2026-12-30

This document describes the isolated Enginium trial deployment on the shared server. It is the reference for pulling code, restarting services, applying migrations, and troubleshooting without affecting the existing Aero stack.

## 1. Critical Rules

- Enginium lives entirely under `/root/Enginium`. Do not modify `/root/AERO`.
- Do not use the existing Aero database `aerospace_erp` or Redis DB `0`. Enginium uses PostgreSQL database `enginium_trial` and Redis DB `1`.
- Apache owns ports `80` and `443`. Do not stop Apache or change the existing Aero vhosts.
- Do not use plain `pm2 ...` for Enginium. Plain PM2 points at the default `PM2_HOME` and manages the other stack. Always use the wrapper:
  - `/root/Enginium/backend/deploy/enginium/bin/pm2-enginium`
- Never run generic `pm2 startup` or `pm2 restart all` from the default PM2 instance.
- Do not run `deploy.sh` or `start-services.sh` for this deployment. Those are for the original development/Aero setup.
- Do not run `git clean -fd` in the server repos. It can delete untracked runtime files and local uploads.
- Never commit `.env` files, secrets, database passwords, or JWT keys. Server env files must be mode `600`.
- Do not run Redis `FLUSHALL` or `FLUSHDB`. Enginium shares the Redis server with the existing stack; only use DB `1` and targeted key deletion.
- Do not edit migrations that have already been applied. Add a new migration for schema changes.
- `design-service` is disabled for this trial (`MODULE_DESIGN_DEVELOPMENT=false`) and is not managed by the Enginium PM2 ecosystem.

## 2. Public Endpoints and Server Layout

| Item | Value |
|---|---|
| Server IP | `103.102.234.246` |
| Frontend URL | `https://enginium.drishtam.com` |
| API URL | `https://api.enginium.drishtam.com` |
| Enginium root | `/root/Enginium` |
| Backend repo | `/root/Enginium/backend` |
| Frontend repo | `/root/Enginium/frontend` |
| Backend env file | `/root/Enginium/backend/.env` |
| Frontend build env | `/root/Enginium/frontend/.env.production` |
| PM2 home | `/root/Enginium/.pm2` |
| PM2 dump | `/root/Enginium/.pm2/dump.pm2` |
| PM2 logs | `/root/Enginium/.pm2/logs` |
| PM2 wrapper | `/root/Enginium/backend/deploy/enginium/bin/pm2-enginium` |
| Kafka compose | `/root/Enginium/backend/deploy/enginium/docker-compose.kafka.yml` |
| Kafka data | `/root/Enginium/data/kafka` |
| Local uploads | `/root/Enginium/backend/apps/file-service/uploads` |
| Apache vhosts | `/etc/apache2/sites-available/enginium.conf`, `/etc/apache2/sites-available/enginium-api.conf` |
| Apache logs | `APACHE_LOG_DIR`, normally `/var/log/apache2/enginium*.log` |

Runtime files that must never be overwritten from Git templates:

- `/root/Enginium/backend/.env`
- `/root/Enginium/frontend/.env.production`
- `/etc/apache2/sites-available/enginium*.conf` after Certbot has added SSL blocks
- `/root/Enginium/backend/apps/file-service/uploads`
- `/root/Enginium/data/kafka`

Node is expected at `/root/.nvm/versions/node/v22.20.0/bin`; the PM2 wrapper prepends that path automatically. The backend reads `.env` from the backend root through `packages/config`.

## 3. Ports and Services

| PM2 process | Port | Bind | Notes |
|---|---:|---|---|
| `enginium-frontend` | `3200` | `127.0.0.1` | Next.js production server |
| `enginium-gateway` | `5200` | `127.0.0.1` | Public API entrypoint behind Apache |
| `enginium-auth-service` | `5201` | `127.0.0.1` | Auth, users, roles, admin |
| `enginium-file-service` | `5203` | `127.0.0.1` | Files, uploads, storage config |
| `enginium-material-service` | `5204` | `127.0.0.1` | Material management |
| `enginium-sales-service` | `5205` | `127.0.0.1` | Sales |
| `enginium-engineering-service` | `5206` | `127.0.0.1` | Engineering |
| `enginium-production-service` | `5207` | `127.0.0.1` | Production |
| `enginium-maintenance-service` | `5208` | `127.0.0.1` | Maintenance |
| `enginium-quality-service` | `5209` | `127.0.0.1` | Quality |
| `enginium-settings-service` | `5210` | `127.0.0.1` | Settings |
| `enginium-training-service` | `5211` | `127.0.0.1` | Training |
| `enginium-notification-service` | `5212` | `127.0.0.1` | Notifications |
| `enginium-design-service` | `5213` | Not started | Disabled for this trial |

Do not reuse existing Aero ports `5000-5012`, `3100`, or `4013`.

The backend PM2 definition is `/root/Enginium/backend/ecosystem.enginium.config.js`. It sets `NODE_ENV=production`, `BIND_HOST=127.0.0.1`, and `NODE_OPTIONS=--dns-result-order=ipv4first`. The IPv4-first option is required because some internal service URLs use `localhost` and the services bind to `127.0.0.1`.

## 4. Shared Infrastructure

### PostgreSQL

| Item | Value |
|---|---|
| Host/port | `127.0.0.1:5432` |
| Database | `enginium_trial` |
| App role | `enginium_app` |
| Schema | `public`, owned by `enginium_app` |
| Enginium DB config | `/root/Enginium/backend/.env` |

Check connectivity:

```bash
cd /root/Enginium/backend
sudo -u postgres psql -d enginium_trial -c "SELECT current_database(), current_user;"
sudo -u postgres psql -d enginium_trial -c "SELECT count(*) AS users FROM users;"
```

Use separate Enginium DB credentials. Do not point `.env` at `aerospace_erp`.

### Redis

| Item | Value |
|---|---|
| URL | `redis://127.0.0.1:6379/1` |
| Enginium DB | `1` |
| Cache key prefix | `cache:` |

Never run `FLUSHALL` or `FLUSHDB`. To inspect only Enginium DB:

```bash
redis-cli -n 1 DBSIZE
```

### Kafka

Kafka runs in a dedicated container for Enginium:

| Item | Value |
|---|---|
| Container | `enginium-kafka` |
| Image | `apache/kafka:3.8.0` |
| Listener | `127.0.0.1:9192` |
| Compose file | `/root/Enginium/backend/deploy/enginium/docker-compose.kafka.yml` |
| Data volume | `/root/Enginium/data/kafka` |

Check/start it:

```bash
docker ps --filter name=enginium-kafka
docker logs --tail 100 enginium-kafka
docker compose -f /root/Enginium/backend/deploy/enginium/docker-compose.kafka.yml up -d
```

The container uses `restart: unless-stopped`.

## 5. Apache and SSL

Apache routes the public domains to the loopback-bound apps:

- `enginium.drishtam.com` -> `http://127.0.0.1:3200/`
- `api.enginium.drishtam.com` -> `http://127.0.0.1:5200/`

Repo reference templates are in `deploy/enginium/apache/`. The server vhosts have been updated by Certbot with SSL settings, so do not blindly copy the repo templates over `/etc/apache2/sites-available/enginium*.conf`.

Check configuration and reload safely:

```bash
sudo apache2ctl -t
sudo systemctl reload apache2
```

Check vhosts/logs:

```bash
sudo apache2ctl -S
sudo tail -n 100 /var/log/apache2/enginium-error.log
sudo tail -n 100 /var/log/apache2/enginium-api-error.log
```

SSL was configured with Certbot. Verify renewal status with:

```bash
sudo certbot certificates
sudo systemctl status certbot.timer
```

A `ServerName` warning from `apache2ctl -S` caused by other existing vhosts is not necessarily an Enginium failure; verify the specific `enginium` vhosts and HTTP response.

### Moving the Public Domain

The trial originally used `enginium.jurysoft.com` and `api.enginium.jurysoft.com` and was moved to `enginium.drishtam.com` and `api.enginium.drishtam.com`. Use this sequence whenever the public domain changes.

1. Add DNS records for both hostnames:

   | Type | Name | Value |
   |---|---|---|
   | A | `enginium` (in zone `drishtam.com`) | `103.102.234.246` |
   | A | `api.enginium` (in zone `drishtam.com`) | `103.102.234.246` |

   Verify propagation before running Certbot:

   ```bash
   dig +short enginium.drishtam.com
   dig +short api.enginium.drishtam.com
   ```

   Both must return `103.102.234.246`. Do not use a wildcard or CNAME to an old domain.

2. Deploy temporary HTTP-only vhosts for the new names while keeping the old vhosts active until the new certificate works:

   ```bash
   cd /root/Enginium/backend
   sudo cp deploy/enginium/apache/enginium.conf /etc/apache2/sites-available/enginium-drishtam.conf
   sudo cp deploy/enginium/apache/enginium-api.conf /etc/apache2/sites-available/enginium-api-drishtam.conf
   sudo a2ensite enginium-drishtam enginium-api-drishtam
   sudo apache2ctl -t
   sudo systemctl reload apache2

   curl -I http://enginium.drishtam.com
   curl -sS http://api.enginium.drishtam.com/api/v1/health
   ```

3. Issue the new certificate and let Certbot update the new vhosts:

   ```bash
   sudo certbot --apache -d enginium.drishtam.com -d api.enginium.drishtam.com
   sudo apache2ctl -t
   sudo systemctl reload apache2
   sudo certbot certificates

   curl -I https://enginium.drishtam.com
   curl -sS https://api.enginium.drishtam.com/api/v1/health
   ```

   If Certbot prompts for redirect handling, choose the option that redirects HTTP to HTTPS. Check `/etc/apache2/sites-available/enginium-drishtam.conf` and `enginium-api-drishtam.conf` to confirm each vhost points to its own upstream (`3200` for frontend and `5200` for API).

4. Update backend runtime URLs in `/root/Enginium/backend/.env`:

   ```dotenv
   GATEWAY_URL=https://api.enginium.drishtam.com
   FRONTEND_URL=https://enginium.drishtam.com
   ```

   Restart the backend so notification/file links use the new URLs:

   ```bash
   bash /root/Enginium/backend/deploy/enginium/start-backend.sh
   ```

5. Update the frontend build URL in `/root/Enginium/frontend/.env.production` and rebuild:

   ```dotenv
   NEXT_PUBLIC_API_URL=https://api.enginium.drishtam.com/api/v1
   ```

   ```bash
   cd /root/Enginium/frontend
   npm run build
   /root/Enginium/backend/deploy/enginium/bin/pm2-enginium restart enginium-frontend --update-env
   /root/Enginium/backend/deploy/enginium/bin/pm2-enginium save
   ```

6. After the new HTTPS frontend and API are verified, disable the old vhosts. Keep the old certificate until rollback is no longer needed:

   ```bash
   sudo a2dissite enginium enginium-api
   sudo apache2ctl -t
   sudo systemctl reload apache2
   ```

   To remove the old certificate later, list certificates with `sudo certbot certificates` and run `sudo certbot delete --cert-name <old-cert-name>` only after confirming the new domains are healthy and nobody needs the old domain.

7. Final checks:

   ```bash
   curl -I https://enginium.drishtam.com
   curl -sS https://api.enginium.drishtam.com/api/v1/health
   /root/Enginium/backend/deploy/enginium/bin/pm2-enginium list
   ```

   Then log in at `https://enginium.drishtam.com`, confirm API calls go to `https://api.enginium.drishtam.com`, and check Administration > Users shows the System Administrator account.

## 6. Environment Files

### Backend

Template: `deploy/enginium/backend.env.example`. On the server, the active file is `/root/Enginium/backend/.env` with mode `600`.

Important groups in the backend env:

- DB: `DB_HOST=127.0.0.1`, `DB_PORT=5432`, `DB_NAME=enginium_trial`, `DB_USER=enginium_app`, unique `DB_PASSWORD`.
- URLs: `GATEWAY_URL=https://api.enginium.drishtam.com`, `FRONTEND_URL=https://enginium.drishtam.com`, internal service URLs on `127.0.0.1`.
- Ports: gateway `5200`; services `5201`, `5203-5213`.
- Runtime: `BIND_HOST=127.0.0.1`, `NODE_ENV=production`.
- Security: unique `JWT_SECRET`, `INTERNAL_API_KEY`, 64-hex-character `ENCRYPTION_KEY`.
- Redis: `REDIS_URL=redis://127.0.0.1:6379/1`.
- Kafka: `KAFKA_BROKER=127.0.0.1:9192`.
- Trial settings: `LICENSE_GUARD_ENABLED=false`, `MULTI_LEVEL_ORG=false`, `SUPPORT_WHATSAPP_NUMBER=` empty, `RATE_LIMIT_ENABLED=false`.
- Seed: `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`, `SEED_SAMPLE_USERS=false`.
- Hidden modules: `MODULE_DESIGN_DEVELOPMENT=false`, `MODULE_ENGINEERING_DRAWINGS=false`, `MODULE_PRODUCTION_DEPARTMENT_PROCESS_STEPS=false`, `MODULE_PRODUCTION_MANPOWER_EFFICIENCY=false`, `MODULE_QUALITY_INSPECTION_MOVEMENT=false`, `MODULE_ADMIN_TAT_ALERTS=false`, `MODULE_ADMIN_ACTIVITY_LOGS=false`, `MODULE_SETTINGS_TAT_REMINDERS=false`.

The initial admin account is configured in `.env`; do not copy its password into documentation or chat. The seed sets `mustChangePassword=true`, so change the password on first login. Verify no placeholder values remain in the active env file:

```bash
sudo grep -n "CHANGE_ME" /root/Enginium/backend/.env
```

This should return no matches. Do not confuse the comment line in `backend.env.example` with an active server value.

After editing backend `.env`, restart the backend apps so processes reload the file:

```bash
bash /root/Enginium/backend/deploy/enginium/start-backend.sh
```

### Frontend

Template: `deploy/enginium/frontend.env.production.example`. Active file: `/root/Enginium/frontend/.env.production`.

```dotenv
NEXT_PUBLIC_API_URL=https://api.enginium.drishtam.com/api/v1
MC_PROXY_TARGET=http://127.0.0.1:5200
```

`NEXT_PUBLIC_*` values are baked into the Next.js build. Changing `NEXT_PUBLIC_API_URL` requires `npm run build`; restarting PM2 alone is not enough.

## 7. Initial Bring-Up Reference (Already Completed)

Use this section for recovery or if building another isolated trial environment. Do not repeat destructive steps on the active server.

### 7.1 Clone repositories

```bash
mkdir -p /root/Enginium
git clone https://github.com/Elavarasan-K-jury/enginium-backend.git /root/Enginium/backend
git clone https://github.com/Elavarasan-K-jury/enginium-frontend.git /root/Enginium/frontend
```

### 7.2 Create database

```bash
sudo -u postgres psql -c "CREATE ROLE enginium_app LOGIN PASSWORD '<unique-password>';"
sudo -u postgres psql -c "CREATE DATABASE enginium_trial OWNER enginium_app;"
sudo -u postgres psql -d enginium_trial -c "ALTER SCHEMA public OWNER TO enginium_app;"
```

Put the same credentials in `/root/Enginium/backend/.env`; set `chmod 600`.

### 7.3 Start Kafka

```bash
mkdir -p /root/Enginium/data/kafka
docker compose -f /root/Enginium/backend/deploy/enginium/docker-compose.kafka.yml up -d
```

### 7.4 Install and configure backend

```bash
cd /root/Enginium/backend
npm ci
cp deploy/enginium/backend.env.example .env
chmod 600 .env
# Fill every CHANGE_ME and production value in .env
```

### 7.5 Run migrations

Migrations are per service under `apps/<service>/migrations`. The migration CLI is idempotent and records state per service.

On a fresh database, run `engineering-service` before `material-service`. A material migration references the `parts` table owned by engineering, so the default `migrate.js` order can fail with `relation "parts" does not exist` if material runs first.

For the active trial services:

```bash
cd /root/Enginium/backend

npm run migrate -- engineering-service

for svc in \
  auth-service file-service material-service sales-service \
  production-service maintenance-service quality-service \
  settings-service training-service notification-service
do
  npm run migrate -- "$svc"
done

npm run migrate -- all status
```

`design-service` is intentionally not migrated because it is disabled. It can show pending migrations in status output; that is expected for this trial.

Current migration baseline from initial deployment:

| Service | Migrations applied |
|---|---:|
| auth-service | 19 |
| file-service | 1 |
| engineering-service | 30 |
| material-service | 48 |
| sales-service | 14 |
| production-service | 18 |
| maintenance-service | 6 |
| quality-service | 43 |
| settings-service | 12 |
| training-service | 11 |
| notification-service | 10 |
| design-service | Not migrated (disabled) |

### 7.6 Seed initial data

```bash
cd /root/Enginium/backend
npm run seed:initial
```

With `SEED_SAMPLE_USERS=false`, this creates the initial admin-only dataset: departments, roles, permissions, role-permission links, and the admin user. It does not create demo users.

Verify:

```bash
sudo -u postgres psql -d enginium_trial -c 'SELECT count(*) AS users FROM users;'
sudo -u postgres psql -d enginium_trial -c 'SELECT count(*) AS roles FROM roles;'
sudo -u postgres psql -d enginium_trial -c 'SELECT count(*) AS permissions FROM permissions;'
```

### 7.7 Storage configuration

The local storage provider must have an active row in `storage_configs`:

```bash
sudo -u postgres psql -d enginium_trial -c 'SELECT provider, "isActive" FROM storage_configs;'
```

Expected: one active `local` row (`provider=local`, `"isActive"=t`). Without it, file uploads will fail.

Uploads are stored under `/root/Enginium/backend/apps/file-service/uploads`. Preserve this directory across deployments and back it up with the database.

### 7.8 Build and start frontend

```bash
cd /root/Enginium/frontend
npm ci
cp /root/Enginium/backend/deploy/enginium/frontend.env.production.example .env.production
# Confirm NEXT_PUBLIC_API_URL and MC_PROXY_TARGET
npm run build
```

### 7.9 Start PM2 processes

```bash
bash /root/Enginium/backend/deploy/enginium/start-backend.sh
bash /root/Enginium/backend/deploy/enginium/start-frontend.sh
```

Both scripts use the isolated PM2 wrapper and call `pm2 save` after starting. The backend script starts apps sequentially with a delay so service dependencies come up cleanly.

### 7.10 Apache and TLS

```bash
sudo a2enmod proxy proxy_http headers ssl rewrite
sudo cp /root/Enginium/backend/deploy/enginium/apache/enginium.conf /etc/apache2/sites-available/
sudo cp /root/Enginium/backend/deploy/enginium/apache/enginium-api.conf /etc/apache2/sites-available/
sudo a2ensite enginium enginium-api
sudo apache2ctl -t
sudo systemctl reload apache2
```

SSL: `sudo certbot --apache -d enginium.drishtam.com -d api.enginium.drishtam.com`. Do not re-run this on an already-working cert unless renewing or changing domains. Do not overwrite server vhost files that already contain Certbot's SSL blocks with the repo HTTP templates.

## 8. Routine Backend Deployment

Run these on the server after pushing changes to the backend `master` branch.

```bash
cd /root/Enginium/backend
git status
git pull origin master
```

Only if `package.json` or `package-lock.json` changed:

```bash
npm ci
```

If the pull includes a new migration, apply it for each affected service. Do not run the disabled design service.

```bash
npm run migrate -- <service-name>
npm run migrate -- all status
```

Restart each changed backend service with the isolated wrapper and reload env:

```bash
PM2=/root/Enginium/backend/deploy/enginium/bin/pm2-enginium

$PM2 restart enginium-auth-service --update-env
$PM2 save
$PM2 list
```

Common service changes:

| Change area | Restart process |
|---|---|
| Auth, users, roles, permissions, login | `enginium-auth-service` |
| Gateway routes, middleware, public API config | `enginium-gateway` |
| Uploads, files, storage | `enginium-file-service` |
| Material | `enginium-material-service` |
| Engineering | `enginium-engineering-service` |
| Quality | `enginium-quality-service` |
| Notifications | `enginium-notification-service` |

If multiple backend apps changed, either restart them one by one or use:

```bash
bash /root/Enginium/backend/deploy/enginium/start-backend.sh
```

Notes:

- Restarting multiple apps sequentially causes brief downtime for each affected route; the gateway can report some checks down during the restart window.
- Auth service routes have Redis caching. For example, `GET /users` is cached for 60 seconds under keys beginning with `cache:auth:users`. After a change to user listing, wait 60 seconds or clear only that cache:
  ```bash
  redis-cli -n 1 --scan --pattern 'cache:auth:users*' | xargs -r redis-cli -n 1 del
  ```
- If only source code changed and dependencies did not, `npm ci` is not required.
- Never use plain `pm2 restart`; the process will not be found in the default PM2 namespace.

## 9. Routine Frontend Deployment

```bash
cd /root/Enginium/frontend
git status
git pull origin master
```

Only if dependencies changed:

```bash
npm ci
```

Then rebuild and restart:

```bash
npm run build
/root/Enginium/backend/deploy/enginium/bin/pm2-enginium restart enginium-frontend --update-env
/root/Enginium/backend/deploy/enginium/bin/pm2-enginium save
```

Verify `/root/Enginium/frontend/.env.production` has the production API URL before building. A backend-only API URL change requires a frontend rebuild if it is referenced through `NEXT_PUBLIC_*`.

## 10. PM2 Cheat Sheet

```bash
PM2=/root/Enginium/backend/deploy/enginium/bin/pm2-enginium

$PM2 list
$PM2 logs enginium-gateway --lines 200
$PM2 logs enginium-auth-service --lines 200
$PM2 describe enginium-auth-service
$PM2 restart enginium-auth-service --update-env
$PM2 save
```

For a full backend restart in the isolated namespace, use `start-backend.sh`. For frontend use `start-frontend.sh`.

Do not use:

```bash
pm2 list                  # wrong PM2_HOME
pm2 restart all           # targets the default PM2 namespace
pm2 startup               # generic startup is not the Enginium setup
```

## 11. Verification Checklist

After any deploy:

```bash
# PM2 processes
/root/Enginium/backend/deploy/enginium/bin/pm2-enginium list

# Public frontend
curl -sS -o /dev/null -w 'frontend HTTP %{http_code}\n' https://enginium.drishtam.com

# Public API health
curl -sS https://api.enginium.drishtam.com/api/v1/health

# Local listeners
curl -sS -o /dev/null -w 'frontend-local HTTP %{http_code}\n' http://127.0.0.1:3200
curl -sS -o /dev/null -w 'gateway-local HTTP %{http_code}\n' http://127.0.0.1:5200/api/v1/health
```

Then log in through `https://enginium.drishtam.com` with the admin account to verify the auth flow end to end.

Expected behavior:

- All 12 backend PM2 apps plus `enginium-frontend` are `online`.
- Frontend and local checks return HTTP `200`; a valid browser login succeeds.
- Gateway `/api/v1/health` may report `degraded` because optional `/api/v1/mc` and `/api/v1/lic` Master Controller routes are not available in this trial. All ERP service checks should be `up`. This is expected with `LICENSE_GUARD_ENABLED=false` and is not by itself a deployment failure.
- Apache HTTP requests should return `200` (or a redirect to HTTPS depending on the vhost rules).

Check listeners:

```bash
sudo ss -ltnp | grep -E ':(3200|5200|5201|5203|5204|5205|5206|5207|5208|5209|5210|5211|5212|9192|5432|6379)\b'
```

## 12. Database Migration Notes

- Standard CLI:
  - Apply one service: `npm run migrate -- <service-name>`
  - Status: `npm run migrate -- all status`
  - Revert last migration: `npm run migrate -- <service-name> down`
  - Baseline existing DB without running SQL: `npm run migrate -- all baseline` (not needed on the current trial DB)
- Services also run pending migrations during startup before `sequelize.sync({ alter: true })`. Still apply explicit migrations during deployment so failures are visible before restart.
- `design-service` is intentionally not migrated in this trial. Do not run `npm run migrate -- design-service` unless design is being enabled.
- The fresh-database material/engineering ordering fix is only needed when bootstrapping from an empty DB or restoring into an empty DB.
- Before any risky migration, take a backup (once the backup process is established):
  ```bash
  mkdir -p /root/Enginium/backups
  sudo -u postgres pg_dump -Fc enginium_trial > "/root/Enginium/backups/enginium_trial_$(date +%Y%m%d_%H%M%S).dump"
  ```
- Also back up `/root/Enginium/backend/apps/file-service/uploads` and `/root/Enginium/backend/.env` securely. Backups are not yet automated or copied off-server.

## 13. Troubleshooting

### `pm2 restart` says process not found

Plain `pm2` is using the wrong `PM2_HOME`. Use:

```bash
/root/Enginium/backend/deploy/enginium/bin/pm2-enginium list
/root/Enginium/backend/deploy/enginium/bin/pm2-enginium restart enginium-auth-service --update-env
```

### API returns 502 or frontend does not load

1. Check PM2: `pm2-enginium list`.
2. Check the relevant app log: `pm2-enginium logs <app-name> --lines 200`.
3. Check local listener: `curl -v http://127.0.0.1:<port>/api/health` (or `/` for frontend).
4. Check Apache logs: `/var/log/apache2/enginium-error.log` and `enginium-api-error.log`.
5. Check Apache proxy config: `sudo apache2ctl -S`.

Do not kill processes on ports just because a port is in use; verify it belongs to Enginium first.

### Health is `degraded`

If only `mc` and `lic` are down, this is expected for the trial configuration. Check whether a specific ERP service is down in the health JSON and inspect that service's PM2 log. Do not enable license guard to silence the health status.

### Material migration fails with missing `parts`

This happens on a fresh DB when material migrations run before engineering migrations. Run engineering first, then retry material and the remaining services as shown in section 7.5.

### Users page is stale or shows empty list after deploy

Auth GET responses are cached for 60 seconds. Wait one minute, or clear only the users cache in Redis DB `1`:

```bash
redis-cli -n 1 --scan --pattern 'cache:auth:users*' | xargs -r redis-cli -n 1 del
```

Do not clear the entire Redis database.

### File upload fails

Check `storage_configs` for one active `local` row, check `/root/Enginium/backend/apps/file-service/uploads` permissions, and check the file-service log. The file service reads storage configuration from `auth-service` through Kafka/Redis cache; restarting file-service warms the cache on startup.

### Kafka or notifications fail

```bash
docker ps --filter name=enginium-kafka
docker logs --tail 200 enginium-kafka
```

Confirm backend `.env` has `KAFKA_BROKER=127.0.0.1:9192` and restart the affected app.

### After a server reboot

The isolated PM2 instance is not currently configured as a systemd service. Kafka restarts via Docker policy, but PM2 apps must be started manually:

```bash
bash /root/Enginium/backend/deploy/enginium/start-backend.sh
bash /root/Enginium/backend/deploy/enginium/start-frontend.sh
```

If the saved dump is still valid, `pm2-enginium resurrect` can also be used; the start scripts are safer because they restart existing entries with `--update-env` and call `pm2 save`.

## 14. Known Pending Items

- Isolated systemd service for Enginium PM2 (planned name: `enginium-pm2`) is not yet installed. A server reboot currently requires manual PM2 recovery.
- Automated backups (PostgreSQL dump, uploads, Kafka data, and `.env` protected copy) are not yet configured. Do not treat the server as backed up until off-server copies and restore tests exist.
- Initial admin password must be changed after first login; the seeded credential is temporary and has been shared during setup.
- `design-service` is disabled and not migrated.
- Master Controller/license modules (`mc`/`lic`) are not part of this trial; health `degraded` is expected.
- Certbot renewal should be checked periodically with `certbot certificates` and `systemctl status certbot.timer`.

## 15. Recent Trial Changes

- System Administrator users are now included in Administration > Users listing. The exclusion was removed from `auth-service` `user.service.js` `findAll()` and deployed in backend commit `901d984a`. Assignment-only dropdowns still use `findAssignableUsers()` and continue to exclude system-admin users.
- Initial trial stack brought up on 2026-12-30 with isolated PM2, PostgreSQL `enginium_trial`, Redis DB `1`, Kafka `enginium-kafka`, Apache vhosts, and Certbot TLS.
