# GitHub Actions

In this mode GitHub is the whole stack: **Actions** runs the checks, a **branch** stores the data, **Issues** track outages and **Pages** hosts the site.

## Add it to your project

You need Node.js 20 or newer and git. Inside the project, run:

```bash
npx github:ishaanmanoor/StatusLite setup https://acme.com "API=https://api.acme.com/health"
```

| Service | Write it as |
|---|---|
| Website or API | `https://acme.com` or `"API=https://api.acme.com/health"` |
| TCP port | `"Database=tcp://db.acme.com:5432"` |
| DNS name | `"DNS=dns://acme.com"` |

It writes two things and doesn't commit them:

- `statuslite/`: the config, plus anything else you add for the page, such as `incidents/` or a custom template. Paths in the config are relative to this folder.
- `.github/workflows/statuslite.yml`: calls the `ishaanmanoor/StatusLite` action, which does the work. There's no other code to copy.

Then:

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. Commit and push. The push starts the first check, and the page appears at `https://<user>.github.io/<repo>/`.

Run `setup` again to add services. It keeps everything already in your config. Edit the config by hand for [anything else](configuration.md).

To show an incident, give an issue the `status-page` label. Setup uses that label instead of `incident`, so issues your team already has stay off the page. You can change it with `github.label`.

### If the repository already has a Pages site

A repository has one Pages site, and publishing the status page there would replace it. If setup finds a site, or can't tell, the workflow runs the checks but doesn't publish the page. Add the page to your own site by putting this in the workflow that builds it, after the build and before the upload:

```yaml
- uses: ishaanmanoor/StatusLite@v1
  with:
    check: 'false'      # only build the page
    out: _site/status   # your build folder, plus /status
```

The page loads new results by itself, so your site doesn't have to be rebuilt after every check. If you'd rather replace the existing site, run setup again with `--pages`.

### Action options

| Input | Default | Meaning |
|---|---|---|
| `path` | `statuslite` | Folder that holds `statuslite.config.json` |
| `check` | `true` | Set to `false` to only build the page |
| `out` | a temporary folder | Where to build the page. Anything already in that folder is replaced |

Outputs: `page` (the built folder), `overall` and `changed`.

`@v1` gets compatible updates when they are released. To choose every update yourself, replace `v1` with a full commit ID from [the history](https://github.com/ishaanmanoor/StatusLite/commits/main).

### AI reports

With an `ANTHROPIC_API_KEY` secret, or the key for [another AI](ai.md), the page gets a written status summary. The scheduled weekly report, postmortem pull requests and issue analysis come from `ai-report.yml`, which only a [separate repository](#use-a-separate-repository) has.

### Private repositories

Checks work, but the page can't load results from a private `status-data` branch. It shows the results from the last time it was published, which happens when a service changes status.

## Use a separate repository

1. **Use this template → Create a new repository.** Make it public. Forks work too, but you must enable workflows on the fork's **Actions** tab, because GitHub disables schedules on forks.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. Edit `statuslite.config.json` and commit to `main`.
4. Optional: add repository secrets (**Settings → Secrets and variables → Actions**).
5. **Actions → Monitor → Run workflow** for the first check, then **Actions → Site → Run workflow**.

## Workflows in a separate repository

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
| `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY` | The same, with [another AI](ai.md) |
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

## Updating a separate repository

```bash
git remote add upstream https://github.com/ishaanmanoor/StatusLite.git
git fetch upstream
git merge upstream/main     # your statuslite.config.json is rarely touched upstream
```
