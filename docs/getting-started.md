# Getting started

StatusLite turns one JSON file into a status page with uptime monitoring, incident history, alerts, badges, feeds and AI-written reports. Pick how you want to run it:

| Mode | Best for | Check frequency | Cost |
|---|---|---|---|
| **GitHub Actions + Pages** | Most teams, zero ops | Every 5 min (GitHub's minimum) | Free for public repos |
| **Docker / Node** | Faster checks, private networks, live AI Q&A | Every 10 s or more | Any small server |

Both modes read the same `statuslite.config.json`.

## Option A: add it to a project on GitHub (no server)

Run this inside the project, with your own addresses:

```bash
npx github:ishaanmanoor/StatusLite setup https://acme.com "API=https://api.acme.com/health"
```

It writes `statuslite/statuslite.config.json` and `.github/workflows/statuslite.yml`, then prints the remaining steps: turn on GitHub Pages, commit and push. Run it again with more addresses to watch more services.

You can also [ask an AI agent to do it](mcp.md#set-up-a-status-page), or [use a separate repository](github-actions.md#use-a-separate-repository). The full walkthrough is in [GitHub Actions](github-actions.md).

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
