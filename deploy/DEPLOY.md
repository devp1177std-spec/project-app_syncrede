# Production Deployment Guide (Ubuntu Linux + Docker Compose)

This guide deploys the full stack using `docker-compose.prod.yml` with Nginx, Let's Encrypt HTTPS, internal MinIO storage, LiveKit, PostgreSQL, Redis, and OpenSearch.

## 1. DNS Records

Create A records pointing to your Ubuntu / Lightsail static IPv4:
- `app.yourdomain.com` -> `SERVER_IP`
- `api.yourdomain.com` -> `SERVER_IP`
- `livekit.yourdomain.com` -> `SERVER_IP`

## 2. Firewall Ports (Lightsail / Cloud + UFW)

Allow **only**:
- `22/tcp` (SSH — restrict to your IP if possible)
- `80/tcp` (HTTP redirect + Let's Encrypt ACME challenge)
- `443/tcp` (HTTPS + WSS)
- `7881/tcp` (LiveKit RTC TCP fallback)
- `50000-50100/udp` (LiveKit WebRTC media)

Do **not** open `3000`, `4000`, `5432`, `5433`, `6379`, `9000`, `9001`, `9200`, `9600`, or `7880`.

## 3. Prepare Environment & Config Files

```bash
cp .env.production.example .env.production
chmod 600 .env.production
# Edit .env.production with real domains and strong random secrets

cp deploy/livekit/livekit.yaml.template deploy/livekit/livekit.yaml
chmod 600 deploy/livekit/livekit.yaml
# Edit deploy/livekit/livekit.yaml with the exact LIVEKIT_API_KEY and LIVEKIT_API_SECRET

# Replace "yourdomain.com" with your real domain in:
# - deploy/nginx/default.conf
# - deploy/nginx/http-bootstrap.conf
```

Also add `app.yourdomain.com` to **Firebase Console → Authentication → Settings → Authorized domains**.

## 4. Issue Initial Let's Encrypt Certificate (One-Time)

Start a temporary HTTP-only Nginx container so Certbot can complete the HTTP-01 challenge before `default.conf` references TLS certificates:

```bash
# 1. Start temporary nginx with http-bootstrap.conf
docker run --rm -d --name nginx_bootstrap \
  -p 80:80 \
  -v "$(pwd)/deploy/nginx/http-bootstrap.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$(pwd)/certbot_www_tmp:/var/www/certbot" \
  nginx:1.27-alpine

# Or better, run certbot using the Compose volumes:
docker compose --env-file .env.production -f docker-compose.prod.yml --profile certbot run --rm certbot \
  certonly --webroot -w /var/www/certbot \
  --email you@yourdomain.com --agree-tos --no-eff-email \
  -d app.yourdomain.com -d api.yourdomain.com -d livekit.yourdomain.com
```

> **Tip:** To share the exact `certbot_www` volume cleanly during bootstrap, start only `nginx` with `http-bootstrap.conf` mounted, run the `certbot` command above, then restore `default.conf`.

## 5. Build, Migrate & Start Production Stack

```bash
# Validate resolved Compose config without printing secrets
docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet

# Build production images (NEXT_PUBLIC_* args are read from .env.production)
docker compose --env-file .env.production -f docker-compose.prod.yml build

# Run database migrations explicitly (also runs automatically as migrate dependency)
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate

# Start the full stack
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

## 6. Verify Deployment

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
docker compose --env-file .env.production -f docker-compose.prod.yml exec web id
docker compose --env-file .env.production -f docker-compose.prod.yml exec api id
docker compose --env-file .env.production -f docker-compose.prod.yml exec worker id

curl -fsS https://app.yourdomain.com/api/health
curl -fsS https://api.yourdomain.com/api/health
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=50 api web worker nginx
```

## 7. Certificate Renewal (Cron)

Add a cron entry on the Ubuntu host (e.g. `crontab -e`):

```cron
0 3 * * * cd /path/to/app && docker compose --env-file .env.production -f docker-compose.prod.yml --profile certbot run --rm certbot renew --quiet && docker compose --env-file .env.production -f docker-compose.prod.yml exec -T nginx nginx -s reload
```

## 8. Backups (Recommended Daily Cron)

```bash
# PostgreSQL dump
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U postgres social_db | gzip > "backups/social_db_$(date +%F).sql.gz"
```

Back up `backups/` and the `minio_data` volume off-host (e.g., S3 or Lightsail snapshots).
