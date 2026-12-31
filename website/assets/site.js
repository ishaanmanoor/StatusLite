// StatusLite website: the small-screen menu and the live demo board on the homepage.
document.querySelector('.menu')?.addEventListener('click', (e) => {
  const nav = e.currentTarget.closest('.top');
  e.currentTarget.setAttribute('aria-expanded', String(nav.classList.toggle('open')));
});

/* Live board: the demo's real status, last 30 days. */
const board = document.querySelector('#demo-board');
if (board) {
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const OVERALL = {
    operational: 'All systems operational',
    degraded: 'Some systems are degraded',
    partial_outage: 'Partial outage',
    major_outage: 'Major outage',
    maintenance: 'Scheduled maintenance',
  };
  const LABEL = { up: 'Operational', degraded: 'Degraded', down: 'Outage', maintenance: 'Maintenance', nodata: 'No data' };
  const pct = (v) => (v == null ? '–' : `${Number(v).toFixed(v === 100 ? 0 : 2)}%`);
  const ago = (iso) => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!(m >= 0)) return '';
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60);
    return h < 48 ? `${h} hour${h === 1 ? '' : 's'} ago` : `${Math.floor(h / 24)} days ago`;
  };
  const render = (data) => {
    const rows = data.monitors.map((m) => `<tr>
      <th scope="row">${esc(m.name)}</th>
      <td class="days"><span class="bars" aria-hidden="true">${(m.days || []).slice(-30).map((d) => `<i data-s="${esc(d.status)}" title="${esc(d.date)}: ${esc(LABEL[d.status] || d.status)}"></i>`).join('')}</span></td>
      <td class="num">${pct(m.uptime?.['30d'])}</td>
      <td class="num">${m.latencyMs != null ? `${esc(m.latencyMs)} ms` : '–'}</td>
      <td><span class="now" data-s="${esc(m.status)}">${esc(LABEL[m.status] || m.status)}</span></td>
    </tr>`).join('');
    board.innerHTML = `
      <p class="board-top"><strong>${esc(OVERALL[data.overall] || 'Status unknown')}</strong><span>Last checked ${esc(ago(data.generatedAt)) || 'at an unknown time'}</span></p>
      <table>
        <thead><tr><th scope="col">Service</th><th scope="col" class="days"><span><b>30 days ago</b><b>Today</b></span></th><th scope="col" class="num">Uptime</th><th scope="col" class="num">Response</th><th scope="col">Status</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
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
    board.innerHTML = '<p class="quiet">The live status could not be loaded. <a href="demo/">Open the demo page</a> instead.</p>';
  })();
}
