// StatusLite website: navigation, copy buttons and the live demo board on the homepage.
document.querySelector('.nav-toggle')?.addEventListener('click', (e) => {
  const nav = e.currentTarget.closest('.nav');
  e.currentTarget.setAttribute('aria-expanded', String(nav.classList.toggle('open')));
});

const mainNav = document.querySelector('.nav-links[aria-label="Main"]');
if (mainNav) {
  fetch('assets/navigation.json?v=2')
    .then((response) => {
      if (!response.ok) throw new Error(`Navigation request failed (${response.status})`);
      return response.json();
    })
    .then((websiteLinks) => {
      const currentPath = location.pathname.replace(/\/+$/, '') || '/';
      mainNav.replaceChildren(...websiteLinks.map((item) => {
        const link = document.createElement('a');
        link.href = item.href;
        link.textContent = item.label;
        if (item.external) {
          link.className = 'btn btn-sm';
          link.rel = 'noopener';
        } else {
          const itemPath = new URL(item.href, location.href).pathname.replace(/\/+$/, '') || '/';
          if (currentPath === itemPath || (item.page === 'demo' && currentPath.startsWith(`${itemPath}/`))) {
            link.setAttribute('aria-current', 'page');
          }
        }
        return link;
      }));
    })
    .catch((error) => console.error('Could not load website navigation:', error));
}

document.querySelectorAll('[data-copy]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy);
      const old = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = old), 1400);
    } catch {
      /* clipboard blocked */
    }
  });
});

/* Live board: the demo's real status, drawn with the same shapes as the status page. */
const board = document.querySelector('#demo-board');
if (board) {
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const OVERALL = {
    operational: ['All systems operational', 'Every demo service is responding normally.'],
    degraded: ['Some systems are degraded', 'At least one service is slow or being watched.'],
    partial_outage: ['Partial outage', 'Some services are unavailable right now.'],
    major_outage: ['Major outage', 'Several services are unavailable right now.'],
    maintenance: ['Scheduled maintenance', 'Some services are in planned maintenance.'],
  };
  const LABEL = { up: 'Operational', degraded: 'Degraded', down: 'Outage', maintenance: 'Maintenance', nodata: 'No data' };
  const pct = (v) => (v == null ? '–' : `${Number(v).toFixed(v === 100 ? 0 : 2)}%`);
  const ago = (iso) => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!(m >= 0)) return '';
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60);
    return h < 48 ? `${h} h ago` : `${Math.floor(h / 24)} days ago`;
  };
  const render = (data) => {
    const [title, sub] = OVERALL[data.overall] || OVERALL.operational;
    const monitors = data.monitors || [];
    const ups = monitors.map((m) => m.uptime?.['90d']).filter((v) => v != null);
    const lat = monitors.map((m) => m.latencyMs).filter((v) => v != null).sort((a, b) => a - b);
    const open = (data.incidents || []).filter((i) => !['resolved', 'completed'].includes(i.status)).length;
    board.innerHTML = `
      <div class="board-summary" data-overall="${esc(data.overall)}">
        <span class="status-icon" aria-hidden="true"><span class="pulse"></span></span>
        <div><strong>${esc(title)}</strong><span class="sub">${esc(sub)}</span></div>
        <span class="checked">Last checked <span class="mono">${esc(ago(data.generatedAt))}</span></span>
      </div>
      <dl class="board-stats">
        <div><dt>90-day uptime</dt><dd>${ups.length ? pct(ups.reduce((a, b) => a + b, 0) / ups.length) : '–'}</dd></div>
        <div><dt>Active incidents</dt><dd>${open}</dd></div>
        <div><dt>Median response time</dt><dd>${lat.length ? `${lat[Math.floor((lat.length - 1) / 2)]} ms` : '–'}</dd></div>
      </dl>
      <ul class="board-rows">${monitors
        .map((m) => `<li>
          <span class="name">${esc(m.name)}<small>${m.latencyMs != null ? `${esc(m.latencyMs)} ms` : '–'} · ${pct(m.uptime?.['90d'])}</small></span>
          <span class="mini-bars" aria-hidden="true">${(m.days || []).slice(-60).map((d) => `<i data-s="${esc(d.status)}"></i>`).join('')}</span>
          <span class="badge" data-s="${esc(m.status)}">${esc(LABEL[m.status] || m.status)}</span>
        </li>`)
        .join('')}</ul>`;
  };
  const sources = ['https://raw.githubusercontent.com/ishaanmanoor/StatusLite/status-data/status.json', 'demo/status.json'];
  (async () => {
    for (const url of sources) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const data = await res.json();
        if (Array.isArray(data.monitors)) return render(data);
      } catch {
        /* try the next source */
      }
    }
    board.innerHTML = '<p class="board-empty">The live status could not be loaded. <a href="demo/">Open the demo page</a> instead.</p>';
  })();
}
