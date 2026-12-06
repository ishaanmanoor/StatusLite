/* StatusLite status page client. Vanilla JS, no build step. */
(() => {
  const boot = JSON.parse(document.getElementById('sl-boot').textContent);
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let data = boot.snapshot;

  const OVERALL = {
    operational: ['All systems operational', 'Everything is running normally.'],
    degraded: ['Some systems are degraded', 'Some services are slower than usual or under watch.'],
    partial_outage: ['Partial outage', 'Some services are currently unavailable.'],
    major_outage: ['Major outage', 'Several services are unavailable. We are on it.'],
    maintenance: ['Scheduled maintenance', 'Some services are under planned maintenance.'],
  };
  const LABEL = { up: 'Operational', degraded: 'Degraded', down: 'Outage', maintenance: 'Maintenance', nodata: 'No data' };
  const STATUS_TEXT = {
    investigating: 'Investigating', identified: 'Identified', monitoring: 'Monitoring', resolved: 'Resolved',
    scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed',
  };

  const fmtDate = (iso, opts) => new Date(iso).toLocaleString(undefined, opts || { dateStyle: 'medium', timeStyle: 'short' });
  function ago(iso) {
    if (!iso) return '—';
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'just now';
    const units = [[86400, 'day'], [3600, 'hour'], [60, 'minute']];
    for (const [n, u] of units) if (s >= n) { const v = Math.floor(s / n); return `${v} ${u}${v > 1 ? 's' : ''} ago`; }
    return 'just now';
  }
  function duration(a, b) {
    const m = Math.max(1, Math.round((Date.parse(b || new Date().toISOString()) - Date.parse(a)) / 60000));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    return h < 48 ? `${h} h ${m % 60} min` : `${Math.round(h / 24)} days`;
  }
  const pct = (v) => (v == null ? '—' : `${v.toFixed(v === 100 ? 0 : 2)}%`);

  /* ---------- header ---------- */
  function renderChrome() {
    const s = boot.site;
    document.title = s.title;
    if (s.logo) $('#brand').innerHTML = `<img src="${esc(s.logo)}" alt="${esc(s.title)}">`;
    $('#links').innerHTML = (s.links || []).map((l) => `<a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a>`).join('');
    $('#footer-text').textContent = s.footer || '';
    if (boot.askEndpoint) $('#ask').hidden = false;
  }

  /* ---------- hero + brief ---------- */
  function renderHero() {
    const [title, sub] = OVERALL[data.overall] || OVERALL.operational;
    $('#hero').dataset.s = data.overall;
    $('#overall-title').textContent = title;
    $('#overall-sub').textContent = sub;
    const updated = $('#updated');
    updated.textContent = ago(data.generatedAt);
    updated.dateTime = data.generatedAt;
    updated.title = fmtDate(data.generatedAt);
    const brief = data.ai;
    $('#brief').hidden = !brief?.text;
    if (brief?.text) {
      $('#brief-text').textContent = brief.text;
      $('#brief-time').textContent = `Written ${ago(brief.generatedAt)}`;
    }
  }

  /* ---------- active incidents ---------- */
  function renderActive() {
    const live = data.incidents.filter((i) => !['resolved', 'completed'].includes(i.status));
    $('#active').innerHTML = live
      .map((i) => {
        const when = i.severity === 'maintenance'
          ? `${fmtDate(i.start)} → ${fmtDate(i.end)}`
          : `Started ${ago(i.start)} · ${duration(i.start)}`;
        return `<article class="card incident-card" data-sev="${esc(i.severity)}">
          <h3><span class="pill" data-s="${i.severity === 'maintenance' ? 'maintenance' : i.severity === 'minor' ? 'degraded' : 'down'}">${esc(STATUS_TEXT[i.status] || i.status)}</span>
          <a href="#incident/${encodeURIComponent(i.id)}">${esc(i.title)}</a></h3>
          <p class="meta muted small">${esc(when)}${i.affectedNames?.length ? ` · Affects ${esc(i.affectedNames.join(', '))}` : ''}</p>
          ${i.html ? `<div class="prose">${i.html}</div>` : ''}
        </article>`;
      })
      .join('');
  }

  /* ---------- monitors ---------- */
  function sparkline(recent) {
    const pts = recent.filter((r) => r.ms != null);
    if (pts.length < 2) return '<p class="muted small">Not enough data for a latency chart yet.</p>';
    const max = Math.max(...pts.map((p) => p.ms)) * 1.15 || 1;
    const w = 300, h = 44;
    const xy = pts.map((p, i) => [((i / (pts.length - 1)) * w).toFixed(1), (h - (p.ms / max) * h).toFixed(1)]);
    const line = 'M' + xy.map((p) => p.join(',')).join('L');
    const avg = Math.round(pts.reduce((a, p) => a + p.ms, 0) / pts.length);
    const p95 = [...pts].map((p) => p.ms).sort((a, b) => a - b)[Math.floor(pts.length * 0.95) - 1] ?? pts.at(-1).ms;
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Response time, last ${pts.length} checks">
      <path class="a" d="${line}L${w},${h}L0,${h}Z"/><path class="l" d="${line}"/></svg>
      <div class="bars-foot small muted"><span>Last ${pts.length} checks</span><span>avg ${avg} ms · p95 ${p95} ms</span></div>`;
  }

  function monitorRow(m) {
    const bars = m.days
      .map((d, i) => `<span class="bar" data-s="${d.status}" data-m="${esc(m.id)}" data-i="${i}"></span>`)
      .join('');
    return `<div class="monitor" id="m-${esc(m.id)}">
      <div class="mon-head">
        <div class="mon-name"><i class="dot" data-s="${m.status}"></i><span>${m.link ? `<a href="${esc(m.link)}" rel="noopener">${esc(m.name)}</a>` : esc(m.name)}</span></div>
        <div class="stats"><span class="hide-sm" title="Last response time">${m.latencyMs != null ? `${m.latencyMs} ms` : ''}</span>
          <span title="Uptime, last 90 days">${pct(m.uptime['90d'])}</span>
          <span class="pill" data-s="${m.status}">${LABEL[m.status] || m.status}</span></div>
      </div>
      ${m.description ? `<p class="mon-desc muted small">${esc(m.description)}</p>` : ''}
      ${m.status !== 'up' && m.error ? `<p class="mon-desc small" style="color:var(--${m.status === 'down' ? 'down' : 'degraded'})">${esc(m.error)}</p>` : ''}
      <div class="bars" aria-label="Daily status for the last 90 days">${bars}</div>
      <div class="bars-foot small muted"><span>90 days ago</span><span class="line"></span><span>${pct(m.uptime['30d'])} last 30 days</span><span class="line"></span><span>Today</span></div>
      <button class="mon-toggle" type="button" aria-expanded="false">Show response time ▾</button>
      <div class="mon-extra">${sparkline(m.recent)}
        <p class="small muted">Uptime · 24h ${pct(m.uptime['24h'])} · 7d ${pct(m.uptime['7d'])} · 30d ${pct(m.uptime['30d'])}${m.sslDaysLeft != null ? ` · TLS cert valid ${m.sslDaysLeft} more days` : ''}</p>
      </div>
    </div>`;
  }

  function renderGroups() {
    const groups = new Map();
    for (const m of data.monitors) {
      const g = m.group || '';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(m);
    }
    const rank = { down: 3, degraded: 2, maintenance: 1, up: 0, nodata: 0 };
    const openState = JSON.parse(sessionStorage.getItem('sl-open') || '{}');
    $('#groups').innerHTML = [...groups]
      .map(([name, list]) => {
        const worst = list.reduce((w, m) => (rank[m.status] > rank[w] ? m.status : w), 'up');
        const body = list.map(monitorRow).join('');
        if (!name) return `<div class="card group" style="padding:0">${body.replace('class="monitor"', 'class="monitor" style="border-top:0"')}</div>`;
        const open = openState[name] ?? true;
        return `<details class="card group" style="padding:0" data-g="${esc(name)}" ${open ? 'open' : ''}>
          <summary>${esc(name)}<span class="group-sum"><span class="muted small">${list.length} service${list.length > 1 ? 's' : ''}</span><i class="dot" data-s="${worst}"></i></span></summary>${body}</details>`;
      })
      .join('');
  }

  /* ---------- history ---------- */
  function renderHistory() {
    const past = data.incidents.filter((i) => ['resolved', 'completed'].includes(i.status));
    if (!past.length) {
      $('#history').innerHTML = '<div class="card empty muted">No incidents in the last 90 days. 🎉</div>';
      return;
    }
    const byDay = new Map();
    for (const i of past) {
      const k = fmtDate(i.start, { dateStyle: 'medium' });
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(i);
    }
    $('#history').innerHTML = `<div class="card">${[...byDay]
      .slice(0, 20)
      .map(([d, list]) => `<div class="hist-day"><div class="hist-date">${esc(d)}</div><div>${list
        .map((i) => `<a class="hist-item" href="#incident/${encodeURIComponent(i.id)}"><strong>${esc(i.title)}</strong>
          <span class="small muted">${esc(STATUS_TEXT[i.status] || i.status)}${i.end ? ` · lasted ${duration(i.start, i.end)}` : ''}${i.affectedNames?.length ? ` · ${esc(i.affectedNames.join(', '))}` : ''}</span></a>`)
        .join('')}</div></div>`)
      .join('')}</div>`;
  }

  function renderReport() {
    const r = data.report;
    $('#report').hidden = !r?.html;
    if (r?.html) $('#report-body').innerHTML = `<p class="small muted">Generated ${esc(ago(r.generatedAt))}</p>${r.html}`;
  }

  /* ---------- incident dialog (#incident/<id>) ---------- */
  function openIncident(id) {
    const i = data.incidents.find((x) => x.id === id);
    const dlg = $('#incident-dialog');
    if (!i) return;
    const updates = (i.updates || [])
      .map((u) => `<li><div class="small muted">${esc(fmtDate(u.at))}</div><div class="prose">${u.html}</div></li>`)
      .join('');
    $('#dlg-body').innerHTML = `
      <span class="pill" data-s="${i.severity === 'maintenance' ? 'maintenance' : ['resolved', 'completed'].includes(i.status) ? 'up' : 'down'}">${esc(STATUS_TEXT[i.status] || i.status)}</span>
      <h2 id="dlg-title" style="font-size:1.3rem;margin-top:10px">${esc(i.title)}</h2>
      <p class="small muted">${esc(fmtDate(i.start))}${i.end ? ` → ${esc(fmtDate(i.end))} (${duration(i.start, i.end)})` : ''}${i.affectedNames?.length ? ` · ${esc(i.affectedNames.join(', '))}` : ''}</p>
      <div class="prose">${i.html || '<p class="muted">No details were posted.</p>'}</div>
      ${updates ? `<ul class="timeline">${updates}</ul>` : ''}
      ${i.url ? `<p class="small"><a href="${esc(i.url)}" rel="noopener">View on GitHub →</a></p>` : ''}`;
    if (!dlg.open) dlg.showModal();
  }
  /* ---------- #connect: MCP setup for AI agents ---------- */
  function openConnect() {
    const page = location.origin + location.pathname.replace(/index\.html$/, '');
    const remote = boot.mcpEndpoint ? new URL(boot.mcpEndpoint, page).href : '';
    const args = ['-y', 'github:ishaanmanoor/StatusLite', 'mcp', '--url', page];
    const json = JSON.stringify({ mcpServers: { statuslite: remote ? { url: remote } : { command: 'npx', args } } }, null, 2);
    const vscode = JSON.stringify({ servers: { statuslite: remote ? { type: 'http', url: remote } : { type: 'stdio', command: 'npx', args } } }, null, 2);
    const cli = remote
      ? `claude mcp add --transport http statuslite ${remote}`
      : `claude mcp add statuslite -- npx ${args.join(' ')}`;
    const block = (title, code) => `<h3 style="margin:18px 0 6px;font-size:.95rem">${esc(title)}</h3>
      <div style="position:relative"><pre style="background:var(--bg-2);padding:12px;border-radius:10px;overflow:auto;font-size:.8rem;margin:0"><code>${esc(code)}</code></pre>
      <button class="btn btn-ghost" style="position:absolute;top:6px;right:6px;font-size:.75rem;padding:3px 8px" data-copy="${esc(code)}">Copy</button></div>`;
    $('#dlg-body').innerHTML = `
      <span class="chip chip-ai">MCP</span>
      <h2 id="dlg-title" style="font-size:1.3rem;margin-top:10px">Connect an AI agent</h2>
      <p class="muted small">Give Claude, Cursor, VS Code, Codex or any other agent that supports the Model Context Protocol read-only access to this status page. It can then answer things like “is the API down?” or “what happened last Tuesday?”.</p>
      ${remote ? `<p class="small">Remote endpoint (Streamable HTTP): <code>${esc(remote)}</code></p>` : '<p class="small muted">Runs locally with Node.js 20+ and git installed.</p>'}
      ${block('Claude Code', cli)}
      ${block('Claude Desktop · Cursor · Windsurf · most clients (mcpServers JSON)', json)}
      ${block('VS Code (.vscode/mcp.json)', vscode)}
      <p class="small muted" style="margin-top:14px">Tools: get_status, list_services, get_service, list_incidents, get_incident. <a href="https://ishaanmanoor.github.io/StatusLite/docs.html#mcp" rel="noopener">MCP docs →</a></p>`;
    const dlg = $('#incident-dialog');
    if (!dlg.open) dlg.showModal();
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; setTimeout(() => (b.textContent = 'Copy'), 1400); } catch { /* blocked */ }
  });

  function route() {
    if (location.hash === '#connect') return openConnect();
    const m = location.hash.match(/^#incident\/(.+)$/);
    if (m) openIncident(decodeURIComponent(m[1]));
  }
  $('#incident-dialog').addEventListener('close', () => {
    if (location.hash.startsWith('#incident/') || location.hash === '#connect') history.replaceState(null, '', location.pathname + location.search);
  });

  /* ---------- interactions ---------- */
  const tip = $('#tip');
  document.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.bar');
    if (!b) return;
    const m = data.monitors.find((x) => x.id === b.dataset.m);
    const d = m?.days[Number(b.dataset.i)];
    if (!d) return;
    const date = new Date(d.date + 'T00:00:00Z').toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
    tip.innerHTML = d.status === 'nodata'
      ? `<b>${esc(date)}</b>No data`
      : `<b>${esc(date)}</b>${pct(d.uptime)} uptime${d.avgMs != null ? ` · ${d.avgMs} ms avg` : ''}${d.down ? `<br>${d.down} failed check${d.down > 1 ? 's' : ''}` : ''}`;
    tip.hidden = false;
    const r = b.getBoundingClientRect();
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8)}px`;
    tip.style.top = `${r.top - tip.offsetHeight - 8}px`;
  });
  document.addEventListener('mouseout', (e) => { if (e.target.closest('.bar')) tip.hidden = true; });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('.mon-toggle');
    if (!t) return;
    const row = t.closest('.monitor');
    const open = row.classList.toggle('open');
    t.setAttribute('aria-expanded', String(open));
    t.textContent = open ? 'Hide response time ▴' : 'Show response time ▾';
  });
  document.addEventListener('toggle', (e) => {
    const g = e.target.dataset?.g;
    if (!g) return;
    const s = JSON.parse(sessionStorage.getItem('sl-open') || '{}');
    s[g] = e.target.open;
    sessionStorage.setItem('sl-open', JSON.stringify(s));
  }, true);
  $('#theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.mode === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.mode = next;
    localStorage.setItem('sl-theme', next);
  });
  $('#ask-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#ask-q').value.trim();
    const out = $('#ask-a');
    if (!q) return;
    out.textContent = 'Thinking…';
    try {
      const res = await fetch(boot.askEndpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: q }) });
      const json = await res.json();
      out.textContent = json.answer || json.error || 'No answer.';
    } catch {
      out.textContent = 'Could not reach the AI service.';
    }
  });

  /* ---------- data ---------- */
  function renderAll() {
    renderHero();
    renderActive();
    renderGroups();
    renderHistory();
    renderReport();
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
    } catch { /* keep the snapshot */ }
  }

  renderChrome();
  renderAll();
  route();
  addEventListener('hashchange', route);
  refresh();
  setInterval(refresh, Math.max(20, boot.site.refreshSeconds || 60) * 1000);
  setInterval(() => { $('#updated').textContent = ago(data.generatedAt); }, 30000);
})();
