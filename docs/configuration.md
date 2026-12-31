# Configuration

All settings live in `statuslite.config.json`. Only `monitors` is required. Add `"$schema": "./schema/config.schema.json"` at the top to get autocomplete and validation in your editor. `${NAME}` placeholders anywhere are replaced from environment variables, the GitHub secrets wired into the workflows, or keys of the `STATUSLITE_SECRETS` JSON secret.

## timezone

`"timezone": "America/New_York"` sets where each day starts and ends on the 90-day bars and in the daily uptime numbers. Use any [IANA time zone name](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones). The default is `"UTC"`. Visitors see times of checks and incidents in their own time zone either way; this only decides which day a check counts towards.

## site

| Key | Default | Description |
|---|---|---|
| `title` | `"Status"` | Page title and header text |
| `description` | | Meta description and feed description |
| `url` | | Public URL of the page, used in alerts and feeds |
| `logo` | | Image URL; replaces the title in the header |
| `favicon` | built-in | Favicon URL |
| `template` | `"default"` | A built-in template name (see [templates](templates.md)) or a folder containing a custom `index.html` |
| `css` | | Extra stylesheet file copied into the generated page |
| `head` | | HTML inserted in the page head, such as font links or analytics |
| `theme` | `"light"` | `auto`, `light` or `dark` (visitors can toggle) |
| `accent` | empty | Brand colour (hex); empty uses the selected template's palette |
| `links` | `[]` | Header links: `[{ "label": "Docs", "url": "https://..." }]` |
| `footer` | | Footer text |
| `cname` | | Custom domain for GitHub Pages |
| `dataUrl` | `"auto"` | Live data source. `auto` uses the `status-data` branch on GitHub Actions; `none` shows only the snapshot from build time; or any URL |
| `refreshSeconds` | `60` | How often the open page refreshes data |

## defaults

Applied to every monitor unless the monitor overrides them.

| Key | Default | Description |
|---|---|---|
| `type` | `"http"` | `http`, `tcp` or `dns` |
| `interval` | `60` | Seconds between checks (self-hosted; Actions runs every 5 min) |
| `timeout` | `10000` | Milliseconds before a check fails |
| `retries` | `1` | Extra attempts before marking a check down (reduces flapping) |
| `degradedMs` | `2000` | Responses slower than this are "degraded" |
| `sslWarnDays` | `14` | Degraded when the TLS certificate expires within N days (`0` = off) |

## monitors

See [Monitors & checks](monitors.md) for every option.

## maintenance

```json
"maintenance": [
  { "title": "Database upgrade", "start": "2026-12-20T02:00:00Z", "end": "2026-12-20T03:00:00Z",
    "monitors": ["api"], "description": "Expect brief read-only periods." }
]
```

During the window, failing checks for the listed monitors (or all, if `monitors` is empty) count as **maintenance**: they send no alerts and don't count against uptime.

## notifications

See [Notifications](notifications.md).

## github

| Key | Default | Description |
|---|---|---|
| `issues` | `true` | Open an issue on outage, close it on recovery, and show maintainer incident issues on the page |
| `label` | `"incident"` | Label that marks incident issues |
| `assignees` | `[]` | GitHub usernames to assign to outage issues |

## ai

| Key | Default | Description |
|---|---|---|
| `enabled` | `true` | Master switch (AI also needs a key) |
| `provider` | `"anthropic"` | `anthropic`, `openai`, `gemini`, `openrouter`, `groq`, `mistral`, `deepseek`, `xai` or `openai-compatible`. See [AI features](ai.md) |
| `model` | `"claude-opus-5-5"` | Model id |
| `effort` | `"medium"` | Reasoning effort for reports: `low` to `max` |
| `summary` | `true` | Show the AI status brief on the page |
| `summaryEveryMinutes` | `60` | Refresh the brief at least this often (also refreshed on every status change) |
| `publicAsk` | `false` | Self-hosted: let visitors ask questions |
| `baseUrl` | | `openai-compatible` endpoint, e.g. `http://localhost:11434/v1` |
| `apiKeyEnv` | | `openai-compatible`: name of the env var that holds the key |

## mcp

| Key | Default | Description |
|---|---|---|
| `enabled` | `true` | Self-hosted: expose the read-only MCP endpoint at `POST /mcp`. See [AI agents (MCP)](mcp.md) |

## storage

| Key | Default | Description |
|---|---|---|
| `keepChecks` | `500` | Raw checks kept per monitor |
| `keepDays` | `90` | Days of daily rollups kept |
