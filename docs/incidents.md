# Incidents & maintenance

StatusLite collects incidents from four places and merges them into one timeline.

## 1. Automatic outages

When a monitor goes **down**, StatusLite records an incident and, on GitHub Actions, opens an issue titled "🔴 *Name* is down" with labels `incident`, `automated` and `monitor:<id>`. When the monitor recovers, it comments the downtime and closes the issue.

## 2. GitHub issues (recommended for humans)

Open an issue and add the `incident` label (`status-page` if you used `statuslite setup`; it's the `github.label` setting). The issue body becomes the incident description, and **each comment becomes a timeline update**. Close the issue to mark it resolved. Add a `minor`, `major`, `critical` or `maintenance` label to set the severity (default `major`), and a `monitor:<id>` label to link affected services.

Only issues and comments by the repository **owner, members, collaborators or the Actions bot** are published. Strangers can't post to your status page.

## 3. Markdown files

Add a file to `incidents/` (`statuslite/incidents/` if you used `statuslite setup`), for example `incidents/2026-12-06-api-latency.md`:

```markdown
---
title: Elevated API latency
status: monitoring        # investigating, identified, monitoring or resolved
severity: minor           # minor, major or critical
affected: [api]
start: 2026-12-06T14:05:00Z
end:                      # set when resolved
---

We're seeing slow responses from the API in us-east. A fix is rolling out.

### Update 14:40 UTC
Latency is back to normal. Monitoring.
```

Files starting with `_` and `README.md` are ignored.

## 4. Scheduled maintenance

In the config:

```json
"maintenance": [
  { "title": "Database upgrade", "start": "2026-12-20T02:00:00Z", "end": "2026-12-20T03:00:00Z", "monitors": ["api"] }
]
```

Or as a Markdown file with `severity: maintenance`, `start` and `end`. The page shows the window as **Scheduled**, then **In progress**, then **Completed**. Failures inside the window send no alerts.

## AI postmortems

Once an incident is over, run **Actions → AI reports → Run workflow**, choose `postmortem` and enter the incident id. Claude drafts a postmortem from the raw checks and opens a pull request that adds it to `incidents/`. See [AI features](ai.md).
