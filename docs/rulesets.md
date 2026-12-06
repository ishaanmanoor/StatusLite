# Rulesets & branch protection

StatusLite keeps machine-written data off `main`, so you can lock `main` down properly. The upstream repository uses the three rulesets in `.github/rulesets/`, and you can import the same ones into your copy.

## The rules

### Protect main (`main.json`)

Targets the default branch.

| Rule | Effect |
|---|---|
| Restrict deletions | `main` can't be deleted |
| Block force pushes | History on `main` can't be rewritten |
| Require linear history | No merge commits; use squash or rebase |
| Require a pull request | 1 approving review, stale approvals dismissed on new pushes, all review threads resolved; merge methods: squash or rebase |
| Require status checks | The `ci` job must pass, and the branch must be up to date with `main` |
| Bypass | Repository admins (role id 5) can bypass, so a solo maintainer isn't locked out |

### Protect status-data (`status-data.json`)

Blocks **deletion** of the data branch. Force pushes stay allowed, because the monitor squashes the branch to a single commit on every run.

### Protect release tags (`tags.json`)

Tags matching `v*` can't be deleted, moved or force-updated (admins can bypass).

## Import them

**In the UI:** Settings → Rules → Rulesets → New ruleset → **Import a ruleset**, then pick a file from `.github/rulesets/`.

**With the GitHub CLI:**

```bash
for f in .github/rulesets/*.json; do
  gh api -X POST repos/OWNER/REPO/rulesets --input "$f"
done
```

## Pushing and pulling: the contributor workflow

```bash
# 1. Get the code
gh repo fork ishaanmanoor/StatusLite --clone && cd StatusLite
# 2. Branch from an up-to-date main
git switch main && git pull upstream main
git switch -c feat/dns-checks
# 3. Work, test, commit (Conventional Commits preferred)
npm test && git commit -am "feat(checks): support CAA records"
# 4. Push your branch and open a PR
git push -u origin feat/dns-checks && gh pr create --fill
# 5. Keep it current while it's in review (linear history: rebase, don't merge)
git fetch upstream && git rebase upstream/main && git push --force-with-lease
```

Never push directly to `main`; the ruleset rejects it for non-admins. After a squash merge, delete your branch and `git pull` on `main`.

## Why the bot isn't blocked

The Monitor workflow pushes only to `status-data`, which only has the deletion rule. If you add stricter rules there, add **GitHub Actions** as a bypass actor or the checks will stop publishing.
