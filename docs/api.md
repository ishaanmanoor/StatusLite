# API, feeds & badges

Everything the page shows is also available as files. On GitHub Actions they are on the Pages site (refreshed hourly and on status change) **and** on the `status-data` branch (refreshed every run). Self-hosted, they are served live.

## Endpoints

| Path | Description |
|---|---|
| `status.json` | Full status document: overall, monitors (uptime, 90 daily bars, recent checks), incidents, AI brief |
| `api/v1/summary.json` | Compact summary: overall, per-monitor status/latency/uptime, active incidents |
| `feed.xml` / `rss.xml` | Incident feeds (Atom / RSS) |
| `badges/status.svg` | Overall status badge |
| `badges/<id>.svg` | Per-monitor status badge |
| `badges/<id>-uptime.svg` | 30-day uptime badge |
| `badges/<id>-latency.svg` | Latest response time badge |
| `badges/*.json` | shields.io endpoint badges |

Self-hosted only:

| Path | Description |
|---|---|
| `GET /api/v1/status` | Same as `status.json` |
| `GET /api/v1/monitors/<id>/history` | Raw checks and daily rollups |
| `POST /api/v1/ask` | `{ "question": "..." }` returns `{ "answer": "..." }` (needs `publicAsk`) |
| `POST /mcp` | MCP endpoint for AI agents (Streamable HTTP); see [AI agents (MCP)](mcp.md) |
| `GET /healthz` | Liveness probe |

All JSON endpoints send `Access-Control-Allow-Origin: *`.

## Live badges on GitHub

GitHub's image proxy won't render SVGs from `raw.githubusercontent.com`, so use the shields.io endpoint badge for always-fresh README badges:

```markdown
![Status](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/<owner>/<repo>/status-data/badges/status.json)
![API uptime](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/<owner>/<repo>/status-data/badges/api-uptime.json)
```

Or use the Pages-hosted SVGs directly: `https://<owner>.github.io/<repo>/badges/status.svg`.

## status.json shape

```json
{
  "version": 1,
  "generatedAt": "2026-12-06T14:10:00.000Z",
  "overall": "operational",
  "monitors": [
    {
      "id": "api", "name": "API", "group": "Core", "status": "up",
      "latencyMs": 182, "since": "2026-12-01T09:00:00.000Z",
      "uptime": { "24h": 100, "7d": 99.98, "30d": 99.95, "90d": 99.97 },
      "days": [{ "date": "2026-12-06", "uptime": 100, "avgMs": 175, "status": "up" }],
      "recent": [{ "t": 1765030200000, "ms": 182, "s": 1 }]
    }
  ],
  "incidents": [
    { "id": "gh-12", "title": "API errors", "status": "resolved", "severity": "major",
      "start": "...", "end": "...", "affected": ["api"], "html": "<p>...</p>", "updates": [] }
  ],
  "ai": { "text": "All systems operational...", "generatedAt": "...", "model": "claude-opus-5-5" }
}
```

`overall` is one of `operational`, `degraded`, `partial_outage`, `major_outage` or `maintenance`. In `recent`, `s` is `0` for down, `1` for up, `2` for degraded and `3` for maintenance.
