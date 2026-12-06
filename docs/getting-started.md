# Getting started

StatusLite turns one JSON file into a status page with uptime monitoring, incident history, alerts, badges, feeds and AI-written reports. Pick how you want to run it:

| Mode | Best for | Check frequency | Cost |
|---|---|---|---|
| **GitHub Actions + Pages** | Most teams, zero ops | Every 5 min (GitHub's minimum) | Free for public repos |
| **Docker / Node** | Faster checks, private networks, live AI Q&A | Every 10 s or more | Any small server |

Both modes read the same `statuslite.config.json`.

## Option A: GitHub Actions (no server)

1. Click **Use this template** on [the repository](https://github.com/ishaanmanoor/StatusLite) and create a **public** repo.
2. Go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. Edit `statuslite.config.json` and commit.
4. Go to **Actions → Monitor → Run workflow**, then **Actions → Site → Run workflow**.

Your page is at `https://<user>.github.io/<repo>/`. The full walkthrough is in [GitHub Actions](github-actions.md).

## Option B: Docker

```bash
mkdir my-status && cd my-status
docker run -d --name statuslite -p 3000:3000 -v "$PWD:/config" ghcr.io/ishaanmanoor/statuslite
```

The first start writes a starter `statuslite.config.json` into the folder. Edit it, then `docker restart statuslite`. Open http://localhost:3000. See [Self-hosting](self-hosting.md).

## Option C: Node

```bash
git clone https://github.com/ishaanmanoor/StatusLite && cd StatusLite
npm install
npm run dev          # checks + page + API on http://localhost:3000
```

Requires Node.js 20 or newer.

## A minimal config

```json
{
  "site": { "title": "Acme Status" },
  "monitors": [
    { "name": "Website", "url": "https://acme.com" },
    { "name": "API", "url": "https://api.acme.com/health", "expect": { "status": "200-299" } }
  ]
}
```

Run `node bin/statuslite.js validate` to catch mistakes. Add `"$schema": "./schema/config.schema.json"` to get autocomplete in VS Code.

## Next steps

- [Monitors & checks](monitors.md): keyword, JSON, TCP, DNS and TLS checks
- [Notifications](notifications.md): Slack, Discord, Teams, Telegram, ntfy, webhooks
- [AI features](ai.md): status briefs, postmortems, weekly reports
- [Incidents & maintenance](incidents.md)
