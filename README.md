<div align="center">

<img src="templates/favicon.svg" width="64" height="64" alt="" />

# StatusLite

**Plug-and-play, open-source status pages. Free on GitHub. AI-written incident reports.**

[Website](https://ishaanmanoor.github.io/StatusLite/) · [Live demo](https://ishaanmanoor.github.io/StatusLite/demo/) · [GitHub Actions setup](https://ishaanmanoor.github.io/StatusLite/actions.html) · [Docs](https://ishaanmanoor.github.io/StatusLite/docs.html)

[![CI](https://github.com/ishaanmanoor/StatusLite/actions/workflows/ci.yml/badge.svg)](https://github.com/ishaanmanoor/StatusLite/actions/workflows/ci.yml)
[![Demo status](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/ishaanmanoor/StatusLite/status-data/badges/status.json)](https://ishaanmanoor.github.io/StatusLite/demo/)
[![License: MIT](https://img.shields.io/badge/license-MIT-3ddc97.svg)](LICENSE)

</div>

---

StatusLite turns **one JSON file** into a status page with uptime monitoring, 90-day history, incidents, maintenance windows, alerts, badges, feeds and a JSON API. Claude writes the status brief, weekly reports and postmortem drafts from your real check data.

- **Zero servers**: GitHub Actions runs the checks and GitHub Pages hosts the page, for $0 on public repos.
- **Or one container**: `statuslite serve` gives you checks every 10 s or more, live API and AI Q&A.
- **Lightweight**: zero runtime dependencies in the core, plain JSON storage, and one small page script with no framework.
- **HTTP, TCP, DNS** checks with status ranges, keyword and JSON assertions, latency thresholds, TLS-expiry warnings and retries.
- **Incidents four ways**: automatic outage issues, maintainer GitHub issues (comments become updates), Markdown files, and scheduled maintenance.
- **Alerts**: Slack, Discord, Teams, Telegram, ntfy and webhooks.
- **AI**: status brief, weekly report, postmortem PRs, issue analysis, and Q&A. Claude by default, or OpenAI, Gemini, OpenRouter, Groq, Mistral, DeepSeek, xAI or a local model.
- **Any AI agent can connect over MCP**: Claude, Cursor, VS Code, Codex, Gemini CLI and others can query your page through a built-in, read-only Model Context Protocol server.
- **Private by default**: monitor URLs never reach public data, and only trusted authors can post incidents.

## Quick start: add it to your project (free)

Run this inside a project that's on GitHub, with your own addresses:

```bash
npx github:ishaanmanoor/StatusLite setup https://acme.com "API=https://api.acme.com/health"
```

It adds one folder, `statuslite/`, and one workflow, then prints what's left to do: turn on GitHub Pages and push. Your page appears at `https://<you>.github.io/<repo>/`. If the repository already has a Pages site, setup leaves it alone and shows you how to add the status page to it.

**Or ask your AI agent.** Connect it once inside the project, then say "add a status page for our website and API":

```bash
claude mcp add statuslite -- npx -y github:ishaanmanoor/StatusLite mcp
```

→ [Full guide](docs/github-actions.md)

## Quick start: a separate repository

Prefer to keep the status page on its own? [Use this template](https://github.com/ishaanmanoor/StatusLite/generate), make the repository **public**, choose **GitHub Actions** under **Settings → Pages → Source**, edit `statuslite.config.json`, then run **Monitor** and **Site** from the Actions tab.

## Quick start: Docker

```bash
docker run -d -p 3000:3000 -v "$PWD:/config" -e ANTHROPIC_API_KEY=... ghcr.io/ishaanmanoor/statuslite
```

## Quick start: Node

```bash
git clone https://github.com/ishaanmanoor/StatusLite && cd StatusLite
npm install && npm run dev   # http://localhost:3000
```

## Connect your AI agent (MCP)

```bash
# Claude Code: any StatusLite page, including GitHub Pages
claude mcp add statuslite -- npx -y github:ishaanmanoor/StatusLite mcp --url https://ishaanmanoor.github.io/StatusLite/demo/
```

```json
{ "mcpServers": { "statuslite": { "command": "npx",
  "args": ["-y", "github:ishaanmanoor/StatusLite", "mcp", "--url", "https://your-status-page/"] } } }
```

Self-hosted pages also expose a remote endpoint at `POST /mcp`. Tools: `get_status`, `list_services`, `get_service`, `list_incidents`, `get_incident`. → [MCP docs](docs/mcp.md)

## How it works (GitHub mode)

```
 every 5 min                       on push / hourly / status change
┌──────────────┐  JSON   ┌─────────────────┐   build   ┌──────────────┐
│ monitor.yml  │ ──────▶ │ status-data     │ ────────▶ │ GitHub Pages │
│ HTTP/TCP/DNS │         │ branch (history,│           │ status page  │
│ alerts, AI   │         │ badges, feeds)  │ ◀──────── │ (live fetch) │
└──────┬───────┘         └─────────────────┘   fetch   └──────────────┘
       │ outage ▶ opens issue · recovery ▶ closes it
       ▼
  GitHub Issues  (maintainer comments = incident updates on the page)
```

Data is kept on a separate `status-data` branch, squashed to one commit per run, so `main` stays clean and can be [fully protected](docs/rulesets.md).

## CLI

```
statuslite setup <url> ["Name=url" ...] [--title <text>] [--pages]
statuslite init | validate | check | build | serve
statuslite templates
statuslite eject [template] [--out <folder>]
statuslite mcp                 # inside a project: set up and read its page
statuslite mcp [--url <page> | --repo <owner/name> | --data <dir>] [--http --port 8787]
statuslite ai brief | weekly | postmortem <id> [--write] | ask "<question>"
```

## Documentation

| | |
|---|---|
| [Getting started](docs/getting-started.md) | [Configuration](docs/configuration.md) |
| [Status page templates](docs/templates.md) | [Template gallery](https://ishaanmanoor.github.io/StatusLite/templates.html) |
| [GitHub Actions](docs/github-actions.md) | [Monitors & checks](docs/monitors.md) |
| [Self-hosting & Docker](docs/self-hosting.md) | [Incidents & maintenance](docs/incidents.md) |
| [AI features](docs/ai.md) | [Notifications](docs/notifications.md) |
| [API, feeds & badges](docs/api.md) | [Rulesets & branch protection](docs/rulesets.md) |
| [AI agents (MCP)](docs/mcp.md) | [Comparison](docs/comparison.md) |
| [FAQ](docs/faq.md) | |

## Inspiration

StatusLite builds on ideas from [Upptime](https://github.com/upptime/upptime), [Gatus](https://github.com/TwiN/gatus), [Uptime Kuma](https://github.com/louislam/uptime-kuma), [cState](https://github.com/cstate/cstate) and [Kener](https://github.com/rajnandan1/kener). It's an independent implementation and shares no code with them. See the [comparison](docs/comparison.md).

## Contributing

PRs welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) for the push and pull workflow (`main` is protected by rulesets). Please report security issues privately; see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © ishaanmanoor and contributors
