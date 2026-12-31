# AI agents (MCP)

Every StatusLite page can be connected to AI agents through the [Model Context Protocol](https://modelcontextprotocol.io). Once connected, Claude, Cursor, VS Code Copilot, Codex, Gemini CLI, Windsurf, Zed or any other MCP client can answer questions like *"is the API down?"*, *"what was our uptime last month?"* or *"what happened during Tuesday's incident?"* from your real monitoring data. It can also check status before a deploy.

Access to a page is **read-only**. It exposes exactly what the public page already shows, and never monitor URLs or secrets.

> Every status page has a **Subscribe → Connect an AI agent (MCP)** menu item that shows ready-to-paste config with the page's own URL filled in.

## Set up a status page

An agent can also add a status page to the project you're working on. Connect it from inside the project:

```bash
claude mcp add statuslite -- npx -y github:ishaanmanoor/StatusLite mcp
```

Then ask, for example, "add a status page for our website and API". The agent writes the same files as [`statuslite setup`](github-actions.md#add-it-to-your-project) and tells you what's left to do. It doesn't commit or push. Once the first check has run, the same connection answers questions about the page.

If your client doesn't start servers in the project folder, add `--project /path/to/project`.

## Two ways to connect

| | Works with | How |
|---|---|---|
| **Local bridge (stdio)** | Any StatusLite page, including GitHub Pages | The agent runs `npx -y github:ishaanmanoor/StatusLite mcp --url <page>` on your machine |
| **Remote endpoint (Streamable HTTP)** | Self-hosted `statuslite serve` | Point the agent at `https://status.example.com/mcp` |

The local bridge needs Node.js 20+ and git. It reads the page's live data source (on GitHub that's the `status-data` branch), so answers are as fresh as the last check.

## Client setup

Replace the URL with your status page.

### Claude Code

```bash
claude mcp add statuslite -- npx -y github:ishaanmanoor/StatusLite mcp --url https://ishaanmanoor.github.io/StatusLite/demo/
# self-hosted remote endpoint:
claude mcp add --transport http statuslite https://status.example.com/mcp
```

### Claude Desktop, Cursor, Windsurf and most other clients

These clients use an `mcpServers` JSON file (`claude_desktop_config.json`, `.cursor/mcp.json`, and so on):

```json
{
  "mcpServers": {
    "statuslite": {
      "command": "npx",
      "args": ["-y", "github:ishaanmanoor/StatusLite", "mcp", "--url", "https://ishaanmanoor.github.io/StatusLite/demo/"]
    }
  }
}
```

For a remote endpoint, clients that support remote servers take `{ "url": "https://status.example.com/mcp" }` instead. In Claude Desktop and claude.ai, add remote servers under **Settings → Connectors**.

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "statuslite": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "github:ishaanmanoor/StatusLite", "mcp", "--url", "https://ishaanmanoor.github.io/StatusLite/demo/"]
    }
  }
}
```

Remote: `{ "type": "http", "url": "https://status.example.com/mcp" }`.

### Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.statuslite]
command = "npx"
args = ["-y", "github:ishaanmanoor/StatusLite", "mcp", "--url", "https://ishaanmanoor.github.io/StatusLite/demo/"]
```

### Gemini CLI (`~/.gemini/settings.json`)

```json
{ "mcpServers": { "statuslite": { "command": "npx", "args": ["-y", "github:ishaanmanoor/StatusLite", "mcp", "--url", "https://ishaanmanoor.github.io/StatusLite/demo/"] } } }
```

## Tools

| Tool | Arguments | Returns |
|---|---|---|
| `setup_status_page` | `services`, `title?`, `pages?` | Adds a status page to the project, or adds services to it. Returns the files written and the next steps |
| `check_services` | none | Tries every configured service once and saves nothing |
| `get_status` | none | Headline, overall status, counts, services with problems, active incidents, AI brief |
| `list_services` | `group?`, `status?` | Every service with status, latency and 24h/7d/30d/90d uptime |
| `get_service` | `service` (id or name) | Uptime, latency avg/p50/p95/max, TLS days left, bad days in the last 90, related incidents |
| `list_incidents` | `state?` (`active`, `resolved` or `all`), `service?`, `limit?` | Incidents and maintenance, newest first |
| `get_incident` | `id` | Full description and timeline of updates |
| `ask_status` | `question` | The page's own AI answer (self-hosted only, when `ai.publicAsk` is on) |

`setup_status_page` and `check_services` only exist when the server runs inside a project with no `--url`, `--repo` or `--data`. They are never available over HTTP. Every tool except `setup_status_page` is marked read-only. All of them return JSON as both text and `structuredContent`. There's also one resource, `statuslite://status.json`, containing the full status document.

## Source options for the bridge

```bash
statuslite mcp                                         # the project in the current folder
statuslite mcp --url https://status.acme.com/          # any StatusLite page (or a status.json URL)
statuslite mcp --repo acme/status                      # a GitHub-hosted StatusLite repo (reads status-data)
statuslite mcp --data ./data                           # a local data folder
statuslite mcp --url https://status.acme.com/ --http --port 8787   # serve Streamable HTTP at :8787/mcp
```

`--http` turns the bridge into a remote endpoint. Use it to give a GitHub Pages status page a shareable MCP URL: host it anywhere that runs Node and point agents at `/mcp`.

## Self-hosted endpoint

`statuslite serve` exposes `POST /mcp` (Streamable HTTP with JSON responses, CORS enabled, no sessions needed). To turn it off:

```json
"mcp": { "enabled": false }
```

The endpoint is unauthenticated because it serves the same public data as the page. If your status page is private, put it behind your reverse proxy's auth, and the MCP endpoint is protected with it.

## Example prompts

- "Check our status page. Is anything degraded right now?"
- "Which service had the worst uptime this month, and on which days?"
- "Summarise incident gh-12 for a customer email."
- "Before you deploy, make sure the API and database are up."
