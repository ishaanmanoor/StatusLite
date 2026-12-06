// GitHub Issues integration: auto-open an issue when a monitor goes down,
// close it on recovery, and show maintainer-written "incident" issues on the page.
import { renderMarkdown } from './markdown.js';

const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

export function githubContext(env = process.env) {
  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  return token && repo ? { token, repo } : null;
}

async function gh(ctx, method, route, body) {
  const res = await fetch(`https://api.github.com/repos/${ctx.repo}${route}`, {
    method,
    headers: {
      authorization: `Bearer ${ctx.token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'StatusLite',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`GitHub ${method} ${route} -> ${res.status}`);
  return res.status === 204 ? null : res.json();
}

export async function openOutageIssue(ctx, cfg, monitor, result) {
  const issue = await gh(ctx, 'POST', '/issues', {
    title: `🔴 ${monitor.name} is down`,
    body: [
      `**${monitor.name}** stopped responding at ${new Date().toISOString()}.`,
      '',
      `- Reason: \`${result.error || 'unknown'}\``,
      result.code ? `- HTTP status: \`${result.code}\`` : null,
      result.ms != null ? `- Response time: ${result.ms} ms` : null,
      '',
      'StatusLite opened this issue automatically and will close it when the monitor recovers.',
      'Comments added here by maintainers appear on the status page as incident updates.',
    ]
      .filter((l) => l !== null)
      .join('\n'),
    labels: [cfg.github.label, 'automated', `monitor:${monitor.id}`],
    assignees: cfg.github.assignees || [],
  });
  return issue.number;
}

export async function closeOutageIssue(ctx, number, monitor, downtimeMs) {
  const mins = Math.max(1, Math.round(downtimeMs / 60000));
  await gh(ctx, 'POST', `/issues/${number}/comments`, {
    body: `🟢 **${monitor.name}** recovered after about ${mins} minute${mins === 1 ? '' : 's'}. Closing automatically.`,
  });
  await gh(ctx, 'PATCH', `/issues/${number}`, { state: 'closed', state_reason: 'completed' });
}

/**
 * Incident issues to show on the page. Only issues and comments written by repo
 * owners/members/collaborators (or the GitHub Actions bot, plus any `github.trustedBots`)
 * are published, so a random
 * visitor can't post to your status page.
 */
export async function fetchIncidentIssues(ctx, cfg) {
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const issues = await gh(
    ctx,
    'GET',
    `/issues?state=all&labels=${encodeURIComponent(cfg.github.label)}&since=${since}&per_page=30`,
  );
  const bots = new Set(['github-actions[bot]', ...(cfg.github.trustedBots || [])]);
  const trusted = (x) => TRUSTED.has(x.author_association) || bots.has(x.user?.login);
  const out = [];
  for (const it of issues.filter((i) => !i.pull_request && trusted(i)).slice(0, 20)) {
    let updates = [];
    const fresh = Date.now() - Date.parse(it.updated_at) < 14 * 86400000;
    if (it.comments && fresh) {
      const comments = await gh(ctx, 'GET', `/issues/${it.number}/comments?per_page=30`).catch(() => []);
      updates = comments.filter(trusted).map((c) => ({ at: c.created_at, html: renderMarkdown(c.body) }));
    }
    const labels = it.labels.map((l) => (typeof l === 'string' ? l : l.name));
    const sev = ['critical', 'major', 'minor', 'maintenance'].find((s) => labels.includes(s)) || 'major';
    out.push({
      id: `gh-${it.number}`,
      source: 'github',
      number: it.number,
      url: it.html_url,
      title: it.title.replace(/^🔴\s*/, ''),
      status: it.state === 'closed' ? 'resolved' : 'investigating',
      severity: sev,
      affected: labels.filter((l) => l.startsWith('monitor:')).map((l) => l.slice(8)),
      start: it.created_at,
      end: it.closed_at,
      body: it.body || '',
      html: renderMarkdown(it.body || ''),
      updates,
    });
  }
  return out;
}
