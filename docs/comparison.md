# Comparison

StatusLite builds on ideas from several excellent open-source projects. It's an independent, MIT-licensed implementation that shares no code with them.

| | StatusLite | Upptime | Uptime Kuma | Gatus | Kener | OpenStatus |
|---|---|---|---|---|---|---|
| License | MIT | MIT | MIT | Apache-2.0 | MIT | AGPL-3.0 |
| Runs on | Actions + Pages, or Node/Docker | Actions + Pages | Docker | Binary/Docker | Node + Redis | Docker Compose or hosted |
| Needs a server | No (optional) | No | Yes | Yes | Yes | Yes |
| Config | One JSON file + schema | YAML | Web UI | YAML | Web UI + YAML | Web UI |
| Check types | HTTP, TCP, DNS, TLS expiry | HTTP-focused | Many | Many, rich conditions | Several | Several |
| Incidents | Auto + GitHub issues + Markdown + maintenance | GitHub issues | Manual posts | — | Yes | Yes |
| AI reports | Brief, weekly, postmortems, Q&A | — | — | — | — | — |
| MCP server for AI agents | Built in (stdio + HTTP) | — | — | — | — | — |
| Runtime deps | 0 in core (Anthropic SDK for AI) | Several | Many | Go binary | Many | Many |

Based on each project's public documentation at the time of writing. Corrections are welcome by PR.

## When to pick something else

- You need **dozens of protocols** (ping, MQTT, game servers, Docker containers): **Uptime Kuma**.
- You want a **single Go binary** with rich condition expressions and no page polish requirements: **Gatus**.
- You want a **hosted product** with email subscribers and a team UI today: **OpenStatus** (hosted) or a commercial service.

## What StatusLite adds

- **Two modes, one config**: start free on GitHub, move to Docker when you need 10-second checks, and keep your history files.
- **Data branch architecture**: `main` stays protectable and the repo never bloats.
- **AI as an editor**: drafts arrive as PRs, and the prompts rule out invented root causes.
- **Private by default**: URLs never reach the public JSON unless you opt in, and only trusted authors can post incidents.
