# Self-hosting & Docker

`statuslite serve` runs everything in one process: scheduled checks (per-monitor `interval`, down to 10 seconds), the status page, the JSON API, badges, feeds, alerts and, optionally, live AI Q&A for visitors.

## Docker

```bash
docker run -d --name statuslite --restart unless-stopped \
  -p 3000:3000 -v "$PWD:/config" \
  -e ANTHROPIC_API_KEY=sk-ant-... \
  ghcr.io/ishaanmanoor/statuslite
```

The mounted folder holds:

- `statuslite.config.json`: created on first start if missing
- `incidents/*.md`: optional incident write-ups
- `data/`: history and state (keep this to keep your uptime history)

### docker compose

```yaml
services:
  statuslite:
    image: ghcr.io/ishaanmanoor/statuslite:latest
    restart: unless-stopped
    ports: ['3000:3000']
    volumes: ['./:/config']
    environment:
      - ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY:-}
      - SLACK_WEBHOOK_URL=${SLACK_WEBHOOK_URL:-}
```

## Node

```bash
npm install
node bin/statuslite.js serve --port 3000 --data ./data
```

Environment variables are available in the config as `${NAME}`, exactly like GitHub secrets.

## Behind a reverse proxy

StatusLite serves plain HTTP. Put Caddy, nginx or Traefik in front of it for TLS:

```
status.acme.com {
  reverse_proxy localhost:3000
}
```

## Health check

`GET /healthz` returns `{"ok":true}`. The Docker image already has a `HEALTHCHECK`.

## Live AI Q&A

Set `"ai": { "publicAsk": true }` and an API key. A question box appears on the page and posts to `/api/v1/ask`. It is limited to 5 questions per minute per IP. Remember that each question costs API tokens.

## Static export

To publish the page somewhere else (Netlify, S3, Cloudflare Pages), run checks on a schedule and build:

```bash
node bin/statuslite.js check --data data   # e.g. from cron every minute
node bin/statuslite.js build --data data --out dist
```
