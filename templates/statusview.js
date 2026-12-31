/*
 * StatusLite view adapter. Vanilla JS, no build step.
 *
 * The gallery templates (dashboard, table, journal, ...) draw the page
 * themselves from one simple object instead of filling element ids. This file
 * turns the status document into that object and hands it to the template:
 *
 *   window.renderTemplate = function (S) { ... }   // defined by index.html
 *
 * It runs before app.js, which still does the data refresh, the incident /
 * subscribe / connect dialogs (#incident-dialog), the header links (#links)
 * and the footer text (#footer-text). renderTemplate is called again after
 * every refresh, so keep it idempotent.
 *
 * S = {
 *   brand, footer, generatedAt, tzLabel, brief,
 *   overallState: ok|warn|down|maint, overallText, overallLabel (UPPER CASE),
 *   headline, subline, overallUptime ("99.98" or "–"), activeCount, maintCount,
 *   components: [{ id, name, note, link, checked (HH:MM), current: ok|warn|down|maint|none, uptime, uptimeNum,
 *                  latency: [ms...], latencyNow, error,
 *                  days: [90 x { date: Date, state, mins, uptime, avgMs }] }],
 *   active: null | { id, title, component, started, status, state, url,
 *                    updates: [{ status, time, text }] }  (newest update first),
 *   actives: [ ...every open incident or maintenance, same shape ],
 *   incidents: [{ id, title, sub, comp, sev: down|warn|maint, day, dur, date, url }],
 *   span: days since the first check (30 to 90), so bars do not start with empty months,
 *   firstDay: how many days ago the first check ran,
 *   LABELS, fmt(date, opts), time(iso), ago(iso), dayDate(n), today, esc(s),
 *   tip(day, name)  -> ' data-tip="..."' hover text for one day bar,
 *   tipAll(i)       -> the same for day i (oldest first) across every service
 * }
 *
 * Any element with a data-tip attribute gets the shared hover tooltip (.sl-tip);
 * the first line is shown in bold. Theme it with --sl-tip-bg, --sl-tip-ink,
 * --sl-tip-border, --sl-tip-radius, --sl-tip-font and --sl-tip-shadow.
 */
(() => {
  const bootEl = document.getElementById('sl-boot');
  if (!bootEl) return;
  const boot = JSON.parse(bootEl.textContent);

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const STATE = { up: 'ok', degraded: 'warn', down: 'down', maintenance: 'maint', nodata: 'none' };
  const LABELS = { ok: 'Operational', warn: 'Degraded', down: 'Outage', maint: 'Maintenance', none: 'No data' };
  const OVERALL = {
    operational: ['ok', 'All systems operational', 'Everything is running normally.'],
    degraded: ['warn', 'Partial degradation', 'Some services are slower than usual or being watched.'],
    partial_outage: ['down', 'Partial outage', 'Some services are currently unavailable.'],
    major_outage: ['down', 'Major outage', 'Several services are unavailable.'],
    maintenance: ['maint', 'Scheduled maintenance', 'Some services are in planned maintenance.'],
  };
  const STATUS_TEXT = {
    investigating: 'Investigating', identified: 'Identified', monitoring: 'Monitoring', resolved: 'Resolved',
    scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed',
  };
  const CLOSED = ['resolved', 'completed'];

  const today = new Date();
  const dayDate = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d;
  };
  const fmt = (d, opts) => new Date(d).toLocaleDateString('en-US', opts || { month: 'short', day: 'numeric', year: 'numeric' });
  const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '');
  const tzLabel = (() => {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(today).find((p) => p.type === 'timeZoneName')?.value || 'local time';
    } catch {
      return 'local time';
    }
  })();
  function ago(iso) {
    if (!iso) return 'never';
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  }
  function duration(a, b) {
    const m = Math.max(1, Math.round((Date.parse(b || new Date().toISOString()) - Date.parse(a)) / 60000));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 48) return `${h}h ${String(m % 60).padStart(2, '0')}m`;
    return `${Math.floor(h / 24)}d ${h % 24}h`;
  }
  function plain(html, max = 220) {
    // DOMParser documents are inert: no scripts or event handlers run.
    const t = (new DOMParser().parseFromString(html || '', 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim();
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
  }
  const midnight = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  const daysAgo = (iso) => Math.max(0, Math.round((midnight(today) - midnight(iso)) / 86400000));
  const sevOf = (i) => (i.severity === 'maintenance' ? 'maint' : i.severity === 'minor' ? 'warn' : 'down');

  function component(m) {
    const ms = (m.recent || []).map((r) => r.ms).filter((v) => v != null).slice(-24);
    const now = m.latencyMs ?? ms.at(-1) ?? 0;
    const latency = ms.length >= 2 ? ms : [now, now];
    const u = m.uptime?.['90d'];
    return {
      id: m.id,
      name: m.name,
      note: m.description || m.group || '',
      link: m.link || '',
      checked: time(m.lastCheck),
      current: STATE[m.status] || 'none',
      error: m.status !== 'up' ? m.error || '' : '',
      uptimeNum: u ?? null,
      uptime: u == null ? '–' : u.toFixed(2),
      latency,
      latencyNow: now,
      days: (m.days || []).map((d) => {
        const state = STATE[d.status] || 'none';
        const lost = d.uptime == null ? 0 : Math.round(((100 - d.uptime) / 100) * 1440);
        return { date: new Date(`${d.date}T12:00:00`), state, mins: state === 'warn' || state === 'down' ? lost : 0, uptime: d.uptime, avgMs: d.avgMs ?? null, down: d.down || 0, degraded: d.degraded || 0 };
      }),
    };
  }

  function activeOf(i) {
    const updates = [...(i.updates || [])]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .map((u, n) => ({ status: n === 0 ? STATUS_TEXT[i.status] || 'Update' : 'Update', time: time(u.at), text: plain(u.html) || 'Update posted.' }));
    const first = i.severity === 'maintenance' ? 'Scheduled' : updates.length ? 'Investigating' : STATUS_TEXT[i.status] || 'Investigating';
    updates.push({ status: first, time: time(i.start), text: plain(i.html) || (i.severity === 'maintenance' ? 'Planned maintenance.' : 'We are looking into it.') });
    return {
      id: i.id,
      title: i.title,
      component: (i.affectedNames || []).join(', ') || 'All services',
      started: time(i.start),
      startedAt: i.start,
      status: STATUS_TEXT[i.status] || i.status,
      state: sevOf(i),
      url: i.url || '',
      updates,
    };
  }

  function view(data) {
    const [overallState, overallText, overallSub] = OVERALL[data.overall] || OVERALL.operational;
    const components = data.monitors.map(component);
    const open = data.incidents.filter((i) => !CLOSED.includes(i.status) && (i.severity !== 'maintenance' || i.status === 'in_progress'));
    open.sort((a, b) => (a.severity === 'maintenance') - (b.severity === 'maintenance') || Date.parse(b.start) - Date.parse(a.start));
    const actives = open.map(activeOf);
    const active = actives[0] || null;
    const ups = components.map((c) => c.uptimeNum).filter((v) => v != null);

    const names = (s) => components.filter((c) => c.current === s).map((c) => c.name);
    const join = (list) => (list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
    const parts = [];
    if (names('down').length) parts.push(`${join(names('down'))} ${names('down').length > 1 ? 'are' : 'is'} down.`);
    if (names('warn').length) parts.push(`${join(names('warn'))} ${names('warn').length > 1 ? 'are' : 'is'} degraded.`);
    if (names('maint').length) parts.push(`${join(names('maint'))} ${names('maint').length > 1 ? 'are' : 'is'} in maintenance.`);
    if (parts.length && names('ok').length) parts.push('All other systems operational.');

    const incidents = data.incidents
      .filter((i) => CLOSED.includes(i.status))
      .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
      .slice(0, 10)
      .map((i) => ({
        id: i.id,
        title: i.title,
        sub: plain(i.html, 120),
        comp: (i.affectedNames || []).join(', ') || '–',
        sev: sevOf(i),
        day: daysAgo(i.start),
        date: new Date(i.start),
        dur: i.end ? duration(i.start, i.end) : '–',
        url: i.url || '',
      }));

    // Hover text for one day bar, as a data-tip attribute (newlines become lines).
    const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
    const longDate = (d) => fmt(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    const dayLines = (d) => {
      if (d.state === 'none') return ['No data'];
      const lines = [`${LABELS[d.state]}${d.uptime != null ? ` · ${+d.uptime.toFixed(2)}% uptime` : ''}`];
      if (d.avgMs != null) lines.push(`${d.avgMs} ms average`);
      if (d.down) lines.push(plural(d.down, 'failed check'));
      if (d.degraded) lines.push(plural(d.degraded, 'slow check'));
      return lines;
    };
    const tipAttr = (lines) => ` data-tip="${esc(lines.join('\n'))}"`;
    const tip = (d, name) => (d ? tipAttr([longDate(d.date), ...(name ? [name] : []), ...dayLines(d)]) : '');
    // For a bar that combines every service on day i (oldest first).
    const RANK = { none: 0, ok: 1, maint: 2, warn: 3, down: 4 };
    const tipAll = (i) => {
      const date = components[0]?.days[i]?.date || dayDate(89 - i);
      const hit = components.map((c) => ({ c, d: c.days[i] })).filter((x) => x.d && RANK[x.d.state] > 1).sort((a, b) => RANK[b.d.state] - RANK[a.d.state]);
      const lines = hit.length
        ? hit.map(({ c, d }) => `${c.name}: ${LABELS[d.state]}${d.down ? ` (${plural(d.down, 'failed check')})` : ''}`)
        : [components.some((c) => c.days[i]?.state === 'ok') ? 'All systems operational' : 'No data'];
      return tipAttr([longDate(date), ...lines]);
    };

    // Days worth drawing: back to the first check, 30 at least. Use c.days.slice(-S.span).
    const history = Math.max(1, ...components.map((c) => c.days.length - c.days.findIndex((d) => d.state !== 'none')).filter((n) => n <= 90));
    const span = Math.max(30, history);

    return {
      span,
      firstDay: history - 1,
      tip,
      tipAll,
      brand: boot.site.title,
      footer: boot.site.footer || '',
      generatedAt: data.generatedAt,
      tzLabel,
      brief: data.ai?.text || '',
      overallState,
      overallText,
      overallLabel: overallText.toUpperCase(),
      headline: active && active.state !== 'maint' ? active.title : overallText,
      subline: parts.join(' ') || overallSub,
      overallUptime: ups.length ? (ups.reduce((a, b) => a + b, 0) / ups.length).toFixed(2) : '–',
      activeCount: open.filter((i) => i.severity !== 'maintenance').length,
      maintCount: components.filter((c) => c.current === 'maint').length,
      components,
      active,
      actives,
      incidents,
      LABELS,
      fmt,
      time,
      ago,
      dayDate,
      today,
      esc,
    };
  }

  // Shared styles for the dialogs and header links app.js fills in. Templates
  // can restyle them; set --sl-dlg-bg / --sl-dlg-ink for dark pages.
  const css = document.createElement('style');
  css.textContent = `
.sl-tip{position:fixed;z-index:1000;pointer-events:none;max-width:260px;padding:8px 11px;border-radius:var(--sl-tip-radius,8px);background:var(--sl-tip-bg,#16181d);color:var(--sl-tip-ink,#f4f5f7);border:var(--sl-tip-border,0);font-family:var(--sl-tip-font,inherit);font-size:12.5px;line-height:1.5;box-shadow:var(--sl-tip-shadow,0 8px 24px rgba(0,0,0,.28));text-align:left;white-space:normal}
.sl-tip[hidden]{display:none}
.sl-tip b{display:block;font-weight:700;margin-bottom:2px}
[data-tip]{cursor:default}
[data-tip]:hover{filter:brightness(1.18) saturate(1.1)}`;
  css.textContent += `
:where(.sl-links){display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px}
:where(.sl-links a){color:inherit;opacity:.78;text-decoration:none}
:where(.sl-links a:hover){opacity:1;text-decoration:underline}
#incident-dialog{width:min(640px,calc(100vw - 32px));max-height:calc(100vh - 48px);border:1px solid rgba(127,127,127,.35);border-radius:10px;padding:26px 28px;background:var(--sl-dlg-bg,#fff);color:var(--sl-dlg-ink,#16181d);font:inherit;font-size:15px;line-height:1.55;box-shadow:0 24px 64px rgba(0,0,0,.35)}
#incident-dialog::backdrop{background:rgba(0,0,0,.5)}
#incident-dialog .close{position:absolute;top:10px;right:14px;border:0;background:none;font:inherit;font-size:26px;line-height:1;color:inherit;cursor:pointer}
#incident-dialog h2{margin:.3em 0 .4em;font-size:1.35em;line-height:1.25;color:inherit}
#incident-dialog h3{margin:1.3em 0 .5em;font-size:1em;color:inherit}
#incident-dialog p{margin:.5em 0}
#incident-dialog a{color:inherit}
#incident-dialog .meta{opacity:.7;font-size:.9em}
#incident-dialog .pill{display:inline-block;font-size:.78em;font-weight:600;padding:2px 10px;border-radius:999px;border:1px solid currentColor}
#incident-dialog .pill[data-s=up]{color:#2fa36b}#incident-dialog .pill[data-s=degraded]{color:#d08700}
#incident-dialog .pill[data-s=down]{color:#d23b3b}#incident-dialog .pill[data-s=maintenance]{color:#3b82f6}
#incident-dialog .timeline{list-style:none;margin:16px 0 0;padding:0 0 0 14px;border-left:2px solid rgba(127,127,127,.3)}
#incident-dialog .timeline li{padding:0 0 12px}
#incident-dialog .code-block{position:relative;background:rgba(127,127,127,.12);border-radius:6px;padding:10px 12px;overflow:auto}
#incident-dialog pre{margin:0;font-size:12.5px;white-space:pre-wrap;word-break:break-all}
#incident-dialog code{font-family:ui-monospace,Menlo,Consolas,monospace}
#incident-dialog .copy-btn{position:absolute;top:6px;right:6px;font:inherit;font-size:12px;padding:2px 8px;border-radius:4px;border:1px solid rgba(127,127,127,.4);background:var(--sl-dlg-bg,#fff);color:inherit;cursor:pointer}
#incident-dialog .sub-list{list-style:none;padding:0;margin:12px 0}
#incident-dialog .sub-list a{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid rgba(127,127,127,.25);text-decoration:none}
#incident-dialog .sub-list span{opacity:.6;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9em}`;
  document.head.appendChild(css);

  // One tooltip for every [data-tip] element: hover with a mouse, tap on touch screens.
  const tipEl = document.createElement('div');
  tipEl.className = 'sl-tip';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.hidden = true;
  let tipFor = null;
  function showTip(el) {
    if (!tipEl.isConnected) document.body.appendChild(tipEl);
    const [head, ...rest] = (el.dataset.tip || '').split('\n');
    const b = document.createElement('b');
    b.textContent = head;
    tipEl.replaceChildren(b, ...rest.flatMap((line, i) => (i ? [document.createElement('br'), line] : [line])));
    tipEl.hidden = false;
    tipFor = el;
    const r = el.getBoundingClientRect();
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    tipEl.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8)}px`;
    tipEl.style.top = `${r.top - h - 8 >= 8 ? r.top - h - 8 : Math.min(r.bottom + 8, innerHeight - h - 8)}px`;
  }
  const hideTip = () => {
    tipEl.hidden = true;
    tipFor = null;
  };
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) showTip(el);
  });
  document.addEventListener('mouseout', (e) => {
    if (e.target.closest?.('[data-tip]') && !e.relatedTarget?.closest?.('[data-tip]')) hideTip();
  });
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el && el !== tipFor) showTip(el);
    else if (!el) hideTip();
  });
  addEventListener('scroll', hideTip, { passive: true });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hideTip());

  const draw = (data) => {
    if (typeof window.renderTemplate === 'function' && data?.monitors) window.renderTemplate(view(data));
  };
  document.addEventListener('statuslite:render', (e) => draw(e.detail));
  window.StatusLiteView = { view };
})();
