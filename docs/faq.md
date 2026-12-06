# FAQ

### Is it free?
Yes. The software is MIT licensed, and on a public GitHub repo, Actions and Pages cost nothing. AI features use your own API key, and a quiet day uses about 24 short requests.

### Why only every 5 minutes on GitHub?
That's the shortest schedule GitHub Actions allows, and runs can start late when Actions is busy. For faster checks, self-host with `statuslite serve`. The same config works.

### Can I monitor internal services?
On GitHub-hosted runners, only public endpoints are reachable. For internal services, either self-host StatusLite inside your network, or run `monitor.yml` on a [self-hosted runner](https://docs.github.com/actions/hosting-your-own-runners) by changing `runs-on`.

### How do I move from Upptime?
List your sites as `monitors` (Upptime's `sites:` entries map to `name` + `url`). Your Upptime issues keep working: add the `incident` label to any you want shown, and if they were opened by a bot account other than `github-actions[bot]`, list it in `"github": { "trustedBots": ["upptime-bot"] }`.

### Can I change a monitor's name?
Yes. History is keyed by `id`, so set an explicit `id` before renaming and the history is kept.

### How do I reset history?
Delete `history/<id>.json` on the `status-data` branch (or in `data/` when self-hosting).

### Does the page work without JavaScript?
The data is embedded in the page and rendered by JavaScript, so it needs JavaScript. `status.json` and the feeds work without it.

### Where's the data stored?
In plain JSON files: on the `status-data` branch (Actions) or in `data/` (self-hosted). There's no database to back up.

### How do I report a security issue?
Privately, through [GitHub security advisories](https://github.com/ishaanmanoor/StatusLite/security/advisories/new).
