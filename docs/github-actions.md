# GitHub Actions

In this mode GitHub is the whole stack: **Actions** runs the checks, a **branch** stores the data, **Issues** track outages and **Pages** hosts the site.

## Setup

1. **Use this template → Create a new repository.** Make it public. Forks work too, but you must enable workflows on the fork's **Actions** tab, because GitHub disables schedules on forks.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. Edit `statuslite.config.json` and commit to `main`.
4. Optional: add repository secrets (**Settings → Secrets and variables → Actions**).
5. **Actions → Monitor → Run workflow** for the first check, then **Actions → Site → Run workflow**.

## Workflows

| File | Trigger | Does |
|---|---|---|
| `.github/workflows/monitor.yml` | every 5 min, manual | runs checks, writes the `status-data` branch, opens/closes outage issues, sends alerts, refreshes the AI brief |
| `.github/workflows/site.yml` | push to `main`, hourly, on status change | builds and deploys to Pages |
| `.github/workflows/ai-report.yml` | Mondays 08:00 UTC, manual, `ai-report` label | weekly report, postmortem PR, issue analysis |
| `.github/workflows/ci.yml` | PRs and pushes | syntax, config validation, tests, build smoke test |
| `.github/workflows/docker.yml` | upstream repo only | publishes the Docker image |

## Where the data lives

Check results go to an orphan branch named **`status-data`**, not to `main`:

- `status.json`: the full public document the page reads
- `history/<id>.json`: recent raw checks plus 90 days of daily rollups
- `badges/`, `feed.xml`, `rss.xml`, `api/v1/summary.json`
- `state.json`: internal state (current status, open auto-incidents, AI cache)

The branch is rewritten as a single commit on every run, so it never bloats your repository. The history is inside the JSON. Keeping data off `main` means you can protect `main` with rulesets without blocking the bot.

The published page fetches `https://raw.githubusercontent.com/<owner>/<repo>/status-data/status.json` every minute, so visitors see new data without waiting for a Pages deploy. GitHub's raw CDN may cache it for up to about 5 minutes.

## Secrets

These repository secrets are wired up out of the box and can be used anywhere in the config as `${NAME}`:

| Secret | Used for |
|---|---|
| `ANTHROPIC_API_KEY` | AI brief, reports, postmortems |
| `SLACK_WEBHOOK_URL`, `DISCORD_WEBHOOK_URL`, `TEAMS_WEBHOOK_URL` | Chat alerts |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Telegram alerts |
| `STATUSLITE_SECRETS` | Anything else: a JSON object whose keys become `${KEY}` |

For example, set `STATUSLITE_SECRETS` to `{"ADMIN_HEALTH_TOKEN":"abc123"}` and use it like this:

```json
{ "name": "Admin API", "url": "https://api.acme.com/admin/health",
  "headers": { "Authorization": "Bearer ${ADMIN_HEALTH_TOKEN}" } }
```

Only the secrets listed above are exposed to the workflow; StatusLite never passes your whole secret store to a job. A notification whose secret is missing is skipped quietly, so the demo config's Slack and Discord entries are harmless until you add the secrets.

## Permissions

The workflows declare the minimum `permissions:` they need: `contents: write` to push `status-data`, `issues: write` for outage issues, `actions: write` to trigger a rebuild, and `pages`/`id-token` to deploy. To get postmortem PRs from `ai-report.yml`, enable **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**.

## Limits to know

- GitHub's shortest schedule is 5 minutes, and runs can start late when Actions is busy. Use [self-hosting](self-hosting.md) for faster checks.
- Checks run from GitHub's US-hosted runners. Hosts that block cloud IPs will look "down".
- GitHub pauses schedules in public repos after 60 days without activity. Data pushes normally count as activity; if a schedule pauses, re-enable it from the Actions tab.

## Updating StatusLite in your copy

```bash
git remote add upstream https://github.com/ishaanmanoor/StatusLite.git
git fetch upstream
git merge upstream/main     # your statuslite.config.json is rarely touched upstream
```
