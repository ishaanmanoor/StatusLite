# Monitors & checks

Each entry in `monitors` is one service on the page.

```json
{
  "id": "api",
  "name": "Public API",
  "group": "Core",
  "description": "REST API used by the apps",
  "url": "https://api.acme.com/health",
  "expect": { "status": "200-299", "json": { "path": "status", "equals": "ok" } }
}
```

## Common options

| Key | Description |
|---|---|
| `name` | Display name (required) |
| `id` | Stable id for URLs, badges and history. Defaults to a slug of `name`. **Don't change it later**, or history restarts. |
| `group` | Groups services into collapsible sections |
| `description` | Small text under the name |
| `type` | `http` (default), `tcp` or `dns` |
| `public` | `true` links the name to the checked URL. URLs are hidden by default. |
| `link` | A link to show instead of the checked URL |
| `interval`, `timeout`, `retries`, `degradedMs`, `sslWarnDays` | Override [defaults](configuration.md) |

## HTTP

| Key | Description |
|---|---|
| `url` | URL to request |
| `method` | `GET` (default), `HEAD`, `POST`, ... |
| `headers` | Object of request headers; supports `${SECRET}` |
| `body` | Request body (a string, or an object sent as JSON) |
| `followRedirects` | Default `true` |
| `expect.status` | `200`, `"200-299"`, `"2xx"` or a list of these. Default `"200-399"` |
| `expect.keyword` | The body must contain this text |
| `expect.notKeyword` | The body must **not** contain this text (e.g. `"maintenance"`) |
| `expect.json` | `{ "path": "data.health.0.status", "equals": "ok" }` |

HTTPS monitors also check the TLS certificate. Under `sslWarnDays` the monitor shows as degraded; once expired it shows as down.

## TCP

```json
{ "name": "Postgres", "type": "tcp", "host": "db.acme.com", "port": 5432 }
```

Up if a TCP connection opens within `timeout`.

## DNS

```json
{ "name": "DNS", "type": "dns", "hostname": "acme.com", "recordType": "A",
  "server": "1.1.1.1", "expect": { "contains": "203.0.113." } }
```

`recordType` can be `A`, `AAAA`, `CNAME`, `MX`, `TXT`, `NS`, `SRV` or `CAA`. `server` is optional.

## Status levels

| Status | Meaning |
|---|---|
| **up** | Check passed |
| **degraded** | Passed, but slow (`degradedMs`) or the TLS certificate expires soon |
| **down** | Failed after all retries |
| **maintenance** | Failed during a maintenance window (no alerts, excluded from uptime) |

The overall page status is **major outage** when half or more of the services are down (or a critical incident is open), **partial outage** when any are down, **degraded** when any are degraded or an incident is open, and **operational** otherwise.

Uptime counts degraded as up, because the service was answering.
