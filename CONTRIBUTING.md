# Contributing to StatusLite

Thanks for helping! Bug reports, docs fixes, new check types and design polish are all welcome.

## Ground rules

- **Keep it light.** The core has zero runtime dependencies. New dependencies need a strong reason in the PR.
- **Keep it private by default.** Never put monitor URLs, headers or secrets into public output.
- **Keep it boring to run.** Plain JSON files, no database, Node 20+.

## Local setup

```bash
gh repo fork ishaanmanoor/StatusLite --clone && cd StatusLite
npm install
npm test                         # unit + integration tests (node:test)
npm run dev                      # http://localhost:3000 with the demo config
node bin/statuslite.js build     # static build into dist/
```

## Branches, pushing and pulling

`main` is protected by a [repository ruleset](docs/rulesets.md):

- All changes go through a **pull request**; direct pushes are rejected.
- The **`ci`** check must pass and the branch must be **up to date** with `main`.
- **1 approval** is required; new pushes dismiss earlier approvals; all review threads must be resolved.
- **Linear history**: PRs are squash- or rebase-merged. Rebase your branch instead of merging `main` into it.
- Force-pushes to and deletion of `main` are blocked. `status-data` is bot-owned and can't be deleted.

Typical flow:

```bash
git remote add upstream https://github.com/ishaanmanoor/StatusLite.git   # once
git switch main && git pull --ff-only upstream main
git switch -c fix/keyword-check
# ...edit...
npm test
git commit -am "fix(checks): keyword match ignores BOM"
git push -u origin fix/keyword-check
gh pr create --fill
# when main moves on:
git fetch upstream && git rebase upstream/main && git push --force-with-lease
```

## Commit messages

Short, imperative, ideally [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`.

## Where things live

| Path | What |
|---|---|
| `bin/statuslite.js` | CLI |
| `src/checks.js` | HTTP / TCP / DNS checks |
| `src/engine.js` | Runs checks, state changes, builds `status.json` |
| `src/store.js` | JSON history storage + uptime maths |
| `src/ai.js` | AI brief, postmortems, weekly report, Q&A |
| `src/server.js` | Self-hosted server + API |
| `templates/` | Status page templates, the shared app.js and statusview.js (the data adapter the gallery templates draw from) |
| `website/` | Project website (published only from the upstream repo) |
| `docs/` | Documentation (also rendered on the website) |
| `.github/workflows/` | Monitor, Site, AI reports, CI, Docker |
| `.github/rulesets/` | Branch and tag rulesets |

## Releasing (maintainers)

Bump `version` in `package.json`, merge, then tag: `git tag v1.1.0 && git push upstream v1.1.0`. The Docker workflow publishes `ghcr.io/ishaanmanoor/statuslite:1.1.0`.

## Releasing (maintainer)

Projects run the action from the `v1` tag, so nothing on `main` reaches them until that tag moves.

1. Run `npm version minor --no-git-tag-version` (or `patch`), and merge it.
2. Publish a release with the matching tag, such as `v1.2.0`. The tag also publishes the npm package and the Docker image.
3. Move `v1` to it. Only admins can:

```bash
git fetch --tags --force && git tag -f v1 v1.2.0^{} && git push -f origin refs/tags/v1
```

The npm package is `@ishaanmanoor/statuslite`, because npm refuses `statuslite` as too similar to `stats-lite`. It has to exist before npm can trust the workflow, so the first version is published by hand with `npm login` and `npm publish`. After that, add a Trusted Publisher in the package's settings on npmjs.com: GitHub Actions, `ishaanmanoor/StatusLite`, workflow `publish.yml`.
