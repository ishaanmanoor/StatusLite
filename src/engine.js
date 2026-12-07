// The engine: run checks, record history, detect state changes, fire side
// effects (alerts, GitHub issues, AI brief), and produce the public status JSON.
import { runCheck } from './checks.js';
import { uptime, dailyBars, statusName } from './store.js';
import { loadIncidents, isActive, isMaintenanceNow } from './incidents.js';
import { notify } from './notify.js';
import { githubContext, openOutageIssue, closeOutageIssue, fetchIncidentIssues } from './github.js';
import { aiAvailable, statusBrief } from './ai.js';
import { renderMarkdown } from './markdown.js';

/** Config `maintenance: [...]` entries become maintenance incidents. */
export function configMaintenance(cfg, now = Date.now()) {
  return (cfg.maintenance || []).map((w, i) => {
    const start = new Date(w.start).toISOString();
    const end = new Date(w.end).toISOString();
    const status = now < Date.parse(start) ? 'scheduled' : now > Date.parse(end) ? 'completed' : 'in_progress';
    return {
      id: `maintenance-${i}`,
      source: 'config',
      title: w.title || 'Scheduled maintenance',
      status,
      severity: 'maintenance',
      affected: w.monitors || [],
      start,
      end,
      body: w.description || '',
      html: renderMarkdown(w.description || ''),
    };
  });
}

const inMaintenance = (monitorId, incidents, now) =>
  incidents.some((i) => isMaintenanceNow(i, now) && (!i.affected.length || i.affected.includes(monitorId)));

/**
 * Run every due monitor once. Returns { changes } where each change is
 * { monitor, from, to, result }.
 */
export async function runChecks(cfg, store, { incidents = [], now = Date.now(), force = true, concurrency = 8 } = {}) {
  const due = cfg.monitors.filter((m) => {
    if (force) return true;
    const last = store.state.monitors[m.id]?.lastCheck || 0;
    return now - last >= m.interval * 1000;
  });
  const changes = [];
  const queue = [...due];
  const worker = async () => {
    while (queue.length) {
      const m = queue.shift();
      let result = await runCheck(m);
      if (result.status !== 'up' && inMaintenance(m.id, incidents, now)) {
        result = { ...result, status: 'maintenance' };
      }
      store.record(m.id, result, now);
      const st = (store.state.monitors[m.id] ||= { status: null, since: now });
      st.lastCheck = now;
      st.ms = result.ms ?? null;
      st.error = result.error || null;
      if (result.sslDaysLeft != null) st.sslDaysLeft = result.sslDaysLeft;
      if (st.status !== result.status) {
        changes.push({ monitor: m, from: st.status, to: result.status, result, since: st.since });
        st.status = result.status;
        st.since = now;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, due.length) }, worker));
  return { changes, checked: due.length };
}

/** Alerts + auto-incidents + GitHub issues for state changes. */
export async function handleChanges(cfg, store, changes, { env = process.env, siteUrl = '' } = {}) {
  const ctx = cfg.github.issues ? githubContext(env) : null;
  for (const ch of changes) {
    const { monitor, from, to, result } = ch;
    // First-ever check isn't a "change" worth alerting about unless it's bad.
    if (from === null && to === 'up') continue;
    if (to !== 'maintenance' && from !== 'maintenance') await notify(cfg.notifications, ch, siteUrl);

    const open = store.state.incidents.find((i) => i.monitor === monitor.id && !i.end);
    if (to === 'down' && !open) {
      const inc = {
        id: `auto-${monitor.id}-${Date.now()}`,
        monitor: monitor.id,
        title: `${monitor.name} outage`,
        start: new Date().toISOString(),
        end: null,
        error: result.error || null,
      };
      if (ctx) {
        try {
          inc.issue = await openOutageIssue(ctx, cfg, monitor, result);
        } catch (e) {
          console.warn(`[github] ${e.message}`);
        }
      }
      store.state.incidents.unshift(inc);
    } else if (open && (to === 'up' || to === 'degraded')) {
      open.end = new Date().toISOString();
      if (ctx && open.issue) {
        try {
          await closeOutageIssue(ctx, open.issue, monitor, Date.parse(open.end) - Date.parse(open.start));
        } catch (e) {
          console.warn(`[github] ${e.message}`);
        }
      }
    }
  }
  store.state.incidents = store.state.incidents.slice(0, 100);
}

function overallOf(monitors, activeIncidents) {
  const counts = { down: 0, degraded: 0, maintenance: 0 };
  for (const m of monitors) if (counts[m.status] !== undefined) counts[m.status]++;
  const critical = activeIncidents.some((i) => i.severity === 'critical');
  if (counts.down && (counts.down >= Math.ceil(monitors.length / 2) || critical)) return 'major_outage';
  if (counts.down) return 'partial_outage';
  if (counts.degraded || activeIncidents.length) return 'degraded';
  if (counts.maintenance) return 'maintenance';
  return 'operational';
}

/** Assemble the public status document. Never includes monitor URLs unless `public: true`. */
export function buildStatus(cfg, store, { incidents = [], now = Date.now() } = {}) {
  const monitors = cfg.monitors.map((m) => {
    const h = store.history(m.id);
    const st = store.state.monitors[m.id] || {};
    const last = h.checks.at(-1);
    return {
      id: m.id,
      name: m.name,
      group: m.group || '',
      description: m.description || '',
      link: m.public ? m.link || m.url || '' : m.link || '',
      type: m.type,
      status: st.status || (last ? statusName(last.s) : 'nodata'),
      since: st.since ? new Date(st.since).toISOString() : null,
      lastCheck: st.lastCheck ? new Date(st.lastCheck).toISOString() : null,
      latencyMs: st.ms ?? last?.ms ?? null,
      error: st.status && st.status !== 'up' ? st.error : null,
      sslDaysLeft: st.sslDaysLeft ?? null,
      uptime: {
        '24h': uptime(h, 1, now, cfg.timezone),
        '7d': uptime(h, 7, now, cfg.timezone),
        '30d': uptime(h, 30, now, cfg.timezone),
        '90d': uptime(h, 90, now, cfg.timezone),
      },
      days: dailyBars(h, 90, now, cfg.timezone),
      recent: h.checks.slice(-60).map((c) => ({ t: c.t, ms: c.ms ?? null, s: c.s })),
    };
  });

  const nameOf = Object.fromEntries(cfg.monitors.map((m) => [m.id, m.name]));
  const auto = store.state.incidents.map((i) => ({
    id: i.id,
    source: 'auto',
    title: i.title,
    status: i.end ? 'resolved' : 'investigating',
    severity: 'major',
    affected: [i.monitor],
    start: i.start,
    end: i.end,
    body: i.error ? `Automated check failed: \`${i.error}\`` : '',
    html: i.error ? renderMarkdown(`Automated check failed: \`${i.error}\``) : '',
    issue: i.issue || null,
  }));
  // Prefer a human-written GitHub issue over its auto twin.
  const ghNumbers = new Set(incidents.filter((i) => i.source === 'github').map((i) => i.number));
  const all = [...incidents, ...auto.filter((a) => !a.issue || !ghNumbers.has(a.issue))]
    .map((i) => ({ ...i, affectedNames: i.affected.map((a) => nameOf[a] || a) }))
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));

  const active = all.filter(isActive);
  return {
    version: 1,
    generatedAt: new Date(now).toISOString(),
    timezone: cfg.timezone || 'UTC',
    site: {
      title: cfg.site.title,
      description: cfg.site.description,
      url: cfg.site.url,
    },
    overall: overallOf(monitors, active),
    monitors,
    incidents: all.slice(0, 50),
    ai: store.state.ai?.brief || null,
    report: store.state.ai?.weekly || null,
  };
}

function aiFingerprint(status) {
  return JSON.stringify([
    status.overall,
    status.monitors.map((m) => [m.id, m.status]),
    status.incidents.filter(isActive).map((i) => [i.id, i.status]),
  ]);
}

/** Refresh the AI brief when status changes, or every N minutes. */
export async function maybeRefreshBrief(cfg, store, status, env = process.env) {
  if (!cfg.ai.summary || !aiAvailable(cfg, env)) return false;
  const fp = aiFingerprint(status);
  const prev = store.state.ai || {};
  const age = prev.brief ? Date.now() - Date.parse(prev.brief.generatedAt) : Infinity;
  if (prev.fingerprint === fp && age < cfg.ai.summaryEveryMinutes * 60000) return false;
  try {
    const brief = await statusBrief(cfg, status, env);
    store.state.ai = { ...prev, brief, fingerprint: fp };
    status.ai = brief;
    return true;
  } catch (e) {
    console.warn(`[ai] brief skipped: ${e.message}`);
    return false;
  }
}

/** Human + GitHub + config incidents (no network if GitHub isn't configured). */
export async function gatherIncidents(cfg, { incidentsDir = 'incidents', env = process.env } = {}) {
  const list = [...loadIncidents(incidentsDir), ...configMaintenance(cfg)];
  const ctx = cfg.github.issues ? githubContext(env) : null;
  if (ctx) {
    try {
      list.push(...(await fetchIncidentIssues(ctx, cfg)));
    } catch (e) {
      console.warn(`[github] incidents skipped: ${e.message}`);
    }
  }
  return list;
}
