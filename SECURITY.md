# Security policy

## Reporting a vulnerability

Please **do not** open a public issue. Report privately through
[GitHub security advisories](https://github.com/ishaanmanoor/StatusLite/security/advisories/new).
We aim to acknowledge reports within 72 hours and to ship a fix or mitigation within 14 days for confirmed issues.

## Supported versions

Only the latest release receives security fixes. The `v1` tag always points to it.

## Design notes

- Monitor URLs, headers and secrets are never written to public data unless a monitor sets `"public": true`.
- `${SECRET}` placeholders are expanded in memory only.
- Errors on the page, in issues and in logs are short codes. They never quote the address, headers or expected text of a check.
- A monitor's own headers are only sent to its own site, also after a redirect.
- Addresses with a username or password in them are refused.
- Only issues and comments by the repo owner, members, collaborators, the GitHub Actions bot or bots you list are published as incidents.
- Incident Markdown is rendered by an escaping renderer; raw HTML and `javascript:` links are dropped.
- The self-hosted AI endpoint is off by default. When enabled it is limited per address and in total.
