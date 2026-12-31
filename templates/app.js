/*
 * StatusLite status page runtime. Vanilla JS, no build step.
 *
 * Every built-in template uses this file. It fills in whichever of these
 * elements the template's index.html contains, and skips the rest:
 *
 *   #overall-title #overall-sub #updated     overall status + last update
 *   #brief #brief-text #brief-time           AI summary (hidden when off)
 *   #stat-uptime #stat-active #stat-latency  summary numbers (avg 90-day uptime,
 *                                            open incidents, median response time)
 *   #active                                  open incidents and maintenance; add
 *                                            data-layout="timeline" for a card with
 *                                            a timeline of updates
 *   #active-section                          hidden while nothing is open
 *   #groups                                  services, grouped
 *   #history                                 resolved incidents by day
 *   #history-rows [data-history-filter]      incident history as table rows (tbody)
 *                                            with optional filter buttons
 *   #report #report-body                     weekly report (hidden when off)
 *   #ask #ask-form #ask-q #ask-a             AI Q&A (self-hosted only)
 *   #incident-dialog #dlg-body               dialogs: #incident/<id>, #subscribe, #connect
 *   #links #footer-text #brand #theme #tip   header, footer, theme toggle, tooltip
 *
 * <html data-overall="operational|degraded|partial_outage|major_outage|maintenance">
 * is kept up to date so templates can colour things with CSS alone.
 *
 * After every render it fires `statuslite:render` on document with the status
 * data as `detail`, and exposes `window.StatusLite.data`, so a template can add
 * its own widgets without forking this file.
 */
(() => {
  const bootEl = document.getElementById('sl-boot');
  if (!bootEl) return;
  const boot = JSON.parse(bootEl.textContent);
  const $ = (s) => document.querySelector(s);
  const set = (sel, fn) => {
    const el = $(sel);
    if (el) fn(el);
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let data = boot.snapshot;

  const OVERALL = {
    operational: ['All systems operational', 'Everything is running normally.'],
    degraded: ['Some systems are degraded', 'Some services are slower than usual or being watched.'],
    partial_outage: ['Partial outage', 'Some services are currently unavailable.'],
    major_outage: ['Major outage', 'Several services are unavailable.'],
    maintenance: ['Scheduled maintenance', 'Some services are in planned maintenance.'],
  };
  const LABEL = { up: 'Operational', degraded: 'Degraded', down: 'Outage', maintenance: 'Maintenance', nodata: 'No data' };
  const STATUS_TEXT = {
    investigating: 'Investigating', identified: 'Identified', monitoring: 'Monitoring', resolved: 'Resolved',
    scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed',
  };
  const CLOSED = ['resolved', 'completed'];

  const fmtDate = (iso, opts) => new Date(iso).toLocaleString(undefined, opts || { dateStyle: 'medium', timeStyle: 'short' });
  function ago(iso) {
    if (!iso) return 'never';
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'just now';
    for (const [n, u] of [[86400, 'day'], [3600, 'hour'], [60, 'minute']]) {
      if (s >= n) {
        const v = Math.floor(s / n);
        return `${v} ${u}${v > 1 ? 's' : ''} ago`;
      }
    }
    return 'just now';
  }
  function duration(a, b) {
    const m = Math.max(1, Math.round((Date.parse(b || new Date().toISOString()) - Date.parse(a)) / 60000));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    return h < 48 ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${Math.round(h / 24)} days`;
  }
  const pct = (v) => (v == null ? '–' : `${v.toFixed(v === 100 ? 0 : 2)}%`);
  const sevState = (i) => (i.severity === 'maintenance' ? 'maintenance' : CLOSED.includes(i.status) ? 'up' : i.severity === 'minor' ? 'degraded' : 'down');

  /* ---------- header ---------- */
  function renderChrome() {
    const s = boot.site;
    document.title = s.title;
    if (s.logo) set('#brand', (el) => (el.innerHTML = `<img src="${esc(s.logo)}" alt="${esc(s.title)}">`));
    set('#links', (el) => (el.innerHTML = (s.links || []).map((l) => `<a href="${esc(l.url)}" target="_top" rel="noopener">${esc(l.label)}</a>`).join('')));
    set('#footer-text', (el) => (el.textContent = s.footer || ''));
    if (boot.askEndpoint) set('#ask', (el) => (el.hidden = false));
  }

  /* ---------- overall + summary ---------- */
  function renderHero() {
    const [title, sub] = OVERALL[data.overall] || OVERALL.operational;
    document.documentElement.dataset.overall = data.overall;
    set('#hero', (el) => (el.dataset.s = data.overall));
    set('#overall-title', (el) => (el.textContent = title));
    set('#overall-sub', (el) => (el.textContent = sub));
    set('#updated', (el) => {
      el.textContent = ago(data.generatedAt);
      el.dateTime = data.generatedAt;
      el.title = fmtDate(data.generatedAt);
    });
    const uptimes = data.monitors.map((m) => m.uptime?.['90d']).filter((v) => v != null);
    set('#stat-uptime', (el) => (el.textContent = uptimes.length ? pct(uptimes.reduce((a, b) => a + b, 0) / uptimes.length) : '–'));
    set('#stat-active', (el) => (el.textContent = String(data.incidents.filter((i) => !CLOSED.includes(i.status)).length)));
    const lat = data.monitors.map((m) => m.latencyMs).filter((v) => v != null).sort((a, b) => a - b);
    set('#stat-latency', (el) => (el.textContent = lat.length ? `${lat[Math.floor((lat.length - 1) / 2)]} ms` : '–'));
    const brief = data.ai;
    set('#brief', (el) => (el.hidden = !brief?.text));
    if (brief?.text) {
      set('#brief-text', (el) => (el.textContent = brief.text));
      set('#brief-time', (el) => (el.textContent = `Updated ${ago(brief.generatedAt)}.`));
    }
  }

  /* ---------- open incidents ---------- */
  function timelineCard(i) {
    const state = sevState(i);
    const when = i.severity === 'maintenance' ? `${fmtDate(i.start)} to ${fmtDate(i.end)}` : `${duration(i.start)} ongoing`;
    const entries = [...(i.updates || [])]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .map((u) => ({ title: 'Update', at: u.at, html: u.html }));
    entries.push({ title: i.severity === 'maintenance' ? 'Scheduled' : 'Reported', at: i.start, html: '' });
    return `<article class="card incident" data-sev="${esc(i.severity)}" data-s="${state}">
      <div class="incident-head">
        <div><h3><a href="#incident/${encodeURIComponent(i.id)}">${esc(i.title)}</a></h3>
          <p class="meta">${i.affectedNames?.length ? `${esc(i.affectedNames.join(', '))}. ` : ''}<span class="mono">${esc(when)}</span></p></div>
        <span class="pill" data-s="${state}">${esc(STATUS_TEXT[i.status] || i.status)}</span>
      </div>
      ${i.html ? `<div class="incident-body prose">${i.html}</div>` : ''}
      <ol class="timeline">${entries
        .map((e) => `<li><span class="node" aria-hidden="true"></span><div><h4>${esc(e.title)}</h4><time class="mono" datetime="${esc(e.at)}" title="${esc(fmtDate(e.at))}">${esc(fmtDate(e.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</time></div><div class="prose">${e.html || ''}</div></li>`)
        .join('')}</ol>
    </article>`;
  }

  function renderActive() {
    const open = data.incidents.filter((i) => !CLOSED.includes(i.status));
    set('#active-section', (el) => (el.hidden = !open.length));
    set('#active', (el) => {
      if (el.dataset.layout === 'timeline') {
        el.innerHTML = open.map(timelineCard).join('');
        return;
      }
      el.innerHTML = open
        .map((i) => {
          const when = i.severity === 'maintenance' ? `${fmtDate(i.start)} to ${fmtDate(i.end)}` : `Started ${ago(i.start)}, ${duration(i.start)} so far`;
          return `<article class="incident" data-sev="${esc(i.severity)}" data-s="${sevState(i)}">
            <h3><span class="pill" data-s="${sevState(i)}">${esc(STATUS_TEXT[i.status] || i.status)}</span>
            <a href="#incident/${encodeURIComponent(i.id)}">${esc(i.title)}</a></h3>
            <p class="meta">${esc(when)}${i.affectedNames?.length ? `. Affects ${esc(i.affectedNames.join(', '))}` : ''}</p>
            ${i.html ? `<div class="prose">${i.html}</div>` : ''}
          </article>`;
        })
        .join('');
    });
  }

  /* ---------- services ---------- */
  function sparkline(recent) {
    const pts = recent.filter((r) => r.ms != null);
    if (pts.length < 2) return '<p class="meta">Not enough checks yet for a response-time chart.</p>';
    const max = Math.max(...pts.map((p) => p.ms)) * 1.15 || 1;
    const w = 300, h = 44;
    const xy = pts.map((p, i) => [((i / (pts.length - 1)) * w).toFixed(1), (h - (p.ms / max) * h).toFixed(1)]);
    const line = 'M' + xy.map((p) => p.join(',')).join('L');
    const sorted = pts.map((p) => p.ms).sort((a, b) => a - b);
    const avg = Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length);
    const p95 = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)];
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Response time over the last ${pts.length} checks">
      <path class="a" d="${line}L${w},${h}L0,${h}Z"/><path class="l" d="${line}"/></svg>
      <p class="meta spark-foot"><span>Last ${pts.length} checks</span><span>Average ${avg} ms, 95th percentile ${p95} ms</span></p>`;
  }

  // Bars start at the first check instead of showing months of empty days (30 days at least).
  function span() {
    const seen = data.monitors.map((m) => m.days.length - m.days.findIndex((d) => d.status !== 'nodata')).filter((n) => n <= 90);
    return Math.max(30, ...seen);
  }

  function monitorRow(m) {
    const n = span();
    const from = Math.max(0, m.days.length - n);
    const bars = m.days.slice(from).map((d, j) => [d, from + j]).map(([d, i]) => `<span class="bar" data-s="${d.status}" data-m="${esc(m.id)}" data-i="${i}"></span>`).join('');
    const name = m.link ? `<a href="${esc(m.link)}" rel="noopener">${esc(m.name)}</a>` : esc(m.name);
    return `<div class="monitor" id="m-${esc(m.id)}" data-s="${m.status}">
      <div class="mon-head">
        <div class="mon-name"><i class="dot" data-s="${m.status}"></i><span class="name">${name}</span></div>
        <div class="stats">
          <span class="lat" title="Last response time">${m.latencyMs != null ? `${m.latencyMs} ms` : '–'}</span>
          <span class="u u24" title="Uptime, last 24 hours">${pct(m.uptime['24h'])}</span>
          <span class="u u7" title="Uptime, last 7 days">${pct(m.uptime['7d'])}</span>
          <span class="u u30" title="Uptime, last 30 days">${pct(m.uptime['30d'])}</span>
          <span class="u u90" title="Uptime, last 90 days">${pct(m.uptime['90d'])}</span>
          <span class="pill" data-s="${m.status}">${LABEL[m.status] || m.status}</span>
        </div>
      </div>
      ${m.description ? `<p class="mon-desc">${esc(m.description)}</p>` : ''}
      ${m.status !== 'up' && m.error ? `<p class="mon-error">${esc(m.error)}</p>` : ''}
      <div class="bars" aria-label="Daily status for the last ${n} days">${bars}</div>
      <div class="bars-foot"><span class="from">${n} days ago</span><span class="mid">${pct(m.uptime['90d'])} uptime</span><span class="to">Today</span></div>
      <button class="mon-toggle" type="button" aria-expanded="false">Show response time</button>
      <div class="mon-extra">${sparkline(m.recent)}
        <p class="meta">Uptime: ${pct(m.uptime['24h'])} in 24 hours, ${pct(m.uptime['7d'])} in 7 days, ${pct(m.uptime['30d'])} in 30 days.${m.sslDaysLeft != null ? ` TLS certificate valid for ${m.sslDaysLeft} more days.` : ''}</p>
      </div>
    </div>`;
  }

  function renderGroups() {
    set('#groups', (el) => {
      const groups = new Map();
      for (const m of data.monitors) {
        const g = m.group || '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(m);
      }
      const rank = { down: 3, degraded: 2, maintenance: 1, up: 0, nodata: 0 };
      const openState = JSON.parse(sessionStorage.getItem('sl-open') || '{}');
      el.innerHTML = [...groups]
        .map(([name, list]) => {
          const body = `<div class="group-body">${list.map(monitorRow).join('')}</div>`;
          if (!name) return `<div class="group group-flat">${body}</div>`;
          const worst = list.reduce((w, m) => (rank[m.status] > rank[w] ? m.status : w), 'up');
          const open = openState[name] ?? true;
          return `<details class="group" data-g="${esc(name)}" data-s="${worst}" ${open ? 'open' : ''}>
            <summary><span class="group-name">${esc(name)}</span><span class="group-sum"><span class="count">${list.length} service${list.length > 1 ? 's' : ''}</span><i class="dot" data-s="${worst}"></i></span></summary>${body}</details>`;
        })
        .join('');
    });
  }

  /* ---------- history ---------- */
  function renderHistory() {
    set('#history', (el) => {
      const past = data.incidents.filter((i) => CLOSED.includes(i.status));
      if (!past.length) {
        el.innerHTML = '<p class="empty">No incidents in the last 90 days.</p>';
        return;
      }
      const byDay = new Map();
      for (const i of past) {
        const k = fmtDate(i.start, { dateStyle: 'medium' });
        if (!byDay.has(k)) byDay.set(k, []);
        byDay.get(k).push(i);
      }
      el.innerHTML = [...byDay]
        .slice(0, 20)
        .map(([d, list]) => `<div class="hist-day"><h3 class="hist-date">${esc(d)}</h3><div class="hist-items">${list
          .map((i) => `<a class="hist-item" href="#incident/${encodeURIComponent(i.id)}" data-s="${sevState(i)}"><strong>${esc(i.title)}</strong>
            <span class="meta">${esc(STATUS_TEXT[i.status] || i.status)}${i.end ? `, lasted ${duration(i.start, i.end)}` : ''}${i.affectedNames?.length ? `. ${esc(i.affectedNames.join(', '))}` : ''}</span></a>`)
          .join('')}</div></div>`)
        .join('');
    });
  }

  let historyFilter = 'all';
  function renderHistoryTable() {
    set('#history-rows', (el) => {
      const all = [...data.incidents].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
      const sevLabel = (i) => (i.severity === 'maintenance' ? 'Maintenance' : i.severity === 'minor' ? 'Degraded' : 'Outage');
      const sevData = (i) => (i.severity === 'maintenance' ? 'maintenance' : i.severity === 'minor' ? 'degraded' : 'down');
      const list = all.filter((i) => historyFilter === 'all' || sevData(i) === historyFilter);
      el.innerHTML = list.length
        ? list.map((i) => `<tr>
            <td><a class="inc-title" href="#incident/${encodeURIComponent(i.id)}">${esc(i.title)}</a><div class="inc-sub">${esc(STATUS_TEXT[i.status] || i.status)}</div></td>
            <td class="hide-sm">${esc((i.affectedNames || []).join(', ') || '–')}</td>
            <td><span class="pill" data-s="${sevData(i)}">${sevLabel(i)}</span></td>
            <td class="hide-sm mono muted">${esc(fmtDate(i.start, { month: 'short', day: 'numeric' }))}</td>
            <td class="num mono">${CLOSED.includes(i.status) && i.end ? duration(i.start, i.end) : 'Ongoing'}</td>
          </tr>`).join('')
        : `<tr class="empty-row"><td colspan="5">${all.length ? 'No incidents match this filter.' : 'No incidents in the last 90 days.'}</td></tr>`;
    });
  }
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-history-filter]');
    if (!tab) return;
    historyFilter = tab.dataset.historyFilter;
    document.querySelectorAll('[data-history-filter]').forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
    renderHistoryTable();
  });

  function renderReport() {
    const r = data.report;
    set('#report', (el) => (el.hidden = !r?.html));
    if (r?.html) set('#report-body', (el) => (el.innerHTML = `<p class="meta">Generated ${esc(ago(r.generatedAt))}.</p>${r.html}`));
  }

  /* ---------- dialogs ---------- */
  function showDialog(html) {
    const dlg = $('#incident-dialog');
    const body = $('#dlg-body');
    if (!dlg || !body) return;
    body.innerHTML = html;
    if (!dlg.open) dlg.showModal();
  }

  function openIncident(id) {
    const i = data.incidents.find((x) => x.id === id);
    if (!i) return;
    const updates = (i.updates || []).map((u) => `<li><p class="meta">${esc(fmtDate(u.at))}</p><div class="prose">${u.html}</div></li>`).join('');
    showDialog(`
      <span class="pill" data-s="${sevState(i)}">${esc(STATUS_TEXT[i.status] || i.status)}</span>
      <h2 id="dlg-title">${esc(i.title)}</h2>
      <p class="meta">${esc(fmtDate(i.start))}${i.end ? ` to ${esc(fmtDate(i.end))} (${duration(i.start, i.end)})` : ''}${i.affectedNames?.length ? `. Affects ${esc(i.affectedNames.join(', '))}` : ''}</p>
      <div class="prose">${i.html || '<p class="meta">No details were posted.</p>'}</div>
      ${updates ? `<ol class="timeline">${updates}</ol>` : ''}
      ${i.url ? `<p class="meta"><a href="${esc(i.url)}" rel="noopener">View this incident on GitHub</a></p>` : ''}`);
  }

  function openConnect() {
    const page = location.origin + location.pathname.replace(/index\.html$/, '');
    const remote = boot.mcpEndpoint ? new URL(boot.mcpEndpoint, page).href : '';
    const args = ['-y', 'github:ishaanmanoor/StatusLite', 'mcp', '--url', page];
    const json = JSON.stringify({ mcpServers: { statuslite: remote ? { url: remote } : { command: 'npx', args } } }, null, 2);
    const vscode = JSON.stringify({ servers: { statuslite: remote ? { type: 'http', url: remote } : { type: 'stdio', command: 'npx', args } } }, null, 2);
    const cli = remote ? `claude mcp add --transport http statuslite ${remote}` : `claude mcp add statuslite -- npx ${args.join(' ')}`;
    const block = (title, code) => `<h3>${esc(title)}</h3>
      <div class="code-block"><pre><code>${esc(code)}</code></pre><button class="copy-btn" type="button" data-copy="${esc(code)}">Copy</button></div>`;
    showDialog(`
      <h2 id="dlg-title">Connect an AI agent</h2>
      <p>Give Claude, Cursor, VS Code, Codex or any other agent that supports the Model Context Protocol read-only access to this page. It can then answer questions like “is the API down?” or “what happened last Tuesday?”.</p>
      <p class="meta">${remote ? `Remote endpoint: <code>${esc(remote)}</code>` : 'The connector runs on your machine and needs Node.js 20 or later and git.'}</p>
      ${block('Claude Code', cli)}
      ${block('Claude Desktop, Cursor, Windsurf and most other clients', json)}
      ${block('VS Code (.vscode/mcp.json)', vscode)}
      <p class="meta">Agents can read overall status, services, uptime, latency and incidents. <a href="https://ishaanmanoor.github.io/StatusLite/docs.html#mcp" rel="noopener">MCP setup guide</a></p>`);
  }

  function openSubscribe() {
    const badge = new URL('badges/status.svg', location.href).href;
    showDialog(`
      <h2 id="dlg-title">Subscribe to updates</h2>
      <p>Follow incidents in a feed reader, pull the data into your own tools, or add a live badge to a README.</p>
      <ul class="sub-list">
        <li><a href="feed.xml">Atom feed <span>feed.xml</span></a></li>
        <li><a href="rss.xml">RSS feed <span>rss.xml</span></a></li>
        <li><a href="status.json">JSON API <span>status.json</span></a></li>
        <li><a href="#connect">Connect an AI agent <span>MCP</span></a></li>
      </ul>
      <h3>Status badge</h3>
      <div class="code-block"><pre><code>${esc(`![status](${badge})`)}</code></pre><button class="copy-btn" type="button" data-copy="${esc(`![status](${badge})`)}">Copy</button></div>`);
  }

  function route() {
    if (location.hash === '#connect') return openConnect();
    if (location.hash === '#subscribe') return openSubscribe();
    const m = location.hash.match(/^#incident\/(.+)$/);
    if (m) openIncident(decodeURIComponent(m[1]));
  }
  set('#incident-dialog', (dlg) =>
    dlg.addEventListener('close', () => {
      if (location.hash.startsWith('#incident/') || location.hash === '#connect' || location.hash === '#subscribe') history.replaceState(null, '', location.pathname + location.search);
    }),
  );

  /* ---------- interactions ---------- */
  const tip = $('#tip');
  if (tip) {
    document.addEventListener('mouseover', (e) => {
      const b = e.target.closest('.bar');
      if (!b) return;
      const m = data.monitors.find((x) => x.id === b.dataset.m);
      const d = m?.days[Number(b.dataset.i)];
      if (!d) return;
      const date = new Date(d.date + 'T00:00:00Z').toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
      tip.innerHTML = d.status === 'nodata'
        ? `<b>${esc(date)}</b>No data`
        : `<b>${esc(date)}</b>${esc(m.name)}<br>${LABEL[d.status] || d.status} · ${pct(d.uptime)} uptime${d.avgMs != null ? `<br>${d.avgMs} ms average` : ''}${d.down ? `<br>${d.down} failed check${d.down > 1 ? 's' : ''}` : ''}${d.degraded ? `<br>${d.degraded} slow check${d.degraded > 1 ? 's' : ''}` : ''}`;
      tip.hidden = false;
      const r = b.getBoundingClientRect();
      const tw = tip.offsetWidth;
      tip.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8)}px`;
      tip.style.top = `${r.top - tip.offsetHeight - 8}px`;
    });
    document.addEventListener('mouseout', (e) => {
      if (e.target.closest('.bar')) tip.hidden = true;
    });
  }
  document.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      try {
        await navigator.clipboard.writeText(copy.dataset.copy);
        copy.textContent = 'Copied';
        setTimeout(() => (copy.textContent = 'Copy'), 1400);
      } catch {
        /* clipboard blocked */
      }
      return;
    }
    const t = e.target.closest('.mon-toggle');
    if (!t) return;
    const open = t.closest('.monitor').classList.toggle('open');
    t.setAttribute('aria-expanded', String(open));
    t.textContent = open ? 'Hide response time' : 'Show response time';
  });
  document.addEventListener('toggle', (e) => {
    const g = e.target.dataset?.g;
    if (!g) return;
    const s = JSON.parse(sessionStorage.getItem('sl-open') || '{}');
    s[g] = e.target.open;
    sessionStorage.setItem('sl-open', JSON.stringify(s));
  }, true);
  set('#theme', (btn) =>
    btn.addEventListener('click', () => {
      const next = document.documentElement.dataset.mode === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.mode = next;
      localStorage.setItem('sl-theme', next);
    }),
  );
  set('#ask-form', (form) =>
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = $('#ask-q')?.value.trim();
      const out = $('#ask-a');
      if (!q || !out) return;
      out.textContent = 'Looking at the data…';
      try {
        const res = await fetch(boot.askEndpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: q }) });
        const json = await res.json();
        out.textContent = json.answer || json.error || 'No answer came back. Try rephrasing the question.';
      } catch {
        out.textContent = 'The question could not be sent. Check your connection and try again.';
      }
    }),
  );

  /* ---------- data ---------- */
  function renderAll() {
    renderHero();
    renderActive();
    renderGroups();
    renderHistory();
    renderHistoryTable();
    renderReport();
    document.dispatchEvent(new CustomEvent('statuslite:render', { detail: data }));
  }

  async function refresh() {
    if (!boot.dataUrl) return;
    try {
      const sep = boot.dataUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${boot.dataUrl}${sep}t=${Math.floor(Date.now() / 30000)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const fresh = await res.json();
      if (fresh?.monitors && (!data || fresh.generatedAt >= data.generatedAt)) {
        data = fresh;
        renderAll();
      }
    } catch {
      /* keep the snapshot */
    }
  }

  window.StatusLite = { boot, get data() { return data; }, refresh };
  renderChrome();
  renderAll();
  route();
  addEventListener('hashchange', route);
  refresh();
  setInterval(refresh, Math.max(20, boot.site.refreshSeconds || 60) * 1000);
  setInterval(() => set('#updated', (el) => (el.textContent = ago(data.generatedAt))), 30000);
})();
