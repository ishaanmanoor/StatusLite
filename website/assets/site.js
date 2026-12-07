// Nav toggle + copy buttons for the StatusLite website.
document.querySelector('.nav-toggle')?.addEventListener('click', (e) => {
  const nav = e.currentTarget.closest('.nav');
  e.currentTarget.setAttribute('aria-expanded', String(nav.classList.toggle('open')));
});

// Keep the project navigation identical across every website page.
const websiteLinks = [
  { label: 'Get started', href: 'actions.html', page: 'actions.html' },
  { label: 'Templates', href: 'templates.html', page: 'templates.html' },
  { label: 'Docs', href: 'docs.html', page: 'docs.html' },
  { label: 'Live demo', href: 'demo/', page: 'demo' },
  { label: 'About', href: 'about.html', page: 'about.html' },
  { label: 'GitHub', href: 'https://github.com/ishaanmanoor/StatusLite', external: true },
];
const mainNav = document.querySelector('.nav-links[aria-label="Main"]');
if (mainNav) {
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
}
const logo = document.querySelector('.logo');
if (logo) {
  logo.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#26364b"/><path d="M5 17h5l3-7 5 13 3-6h6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>StatusLite';
}

document.querySelectorAll('[data-copy]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy);
      const old = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = old), 1400);
    } catch { /* clipboard blocked */ }
  });
});

const summary = document.querySelector('#demo-summary');
const serviceList = document.querySelector('#demo-services');
if (summary && serviceList) {
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const overallLabels = {
    operational: 'All systems operational', degraded: 'Some systems are degraded',
    partial_outage: 'Partial outage', major_outage: 'Major outage', maintenance: 'Scheduled maintenance',
  };
  const statusLabels = { up: 'Operational', degraded: 'Degraded', down: 'Outage', maintenance: 'Maintenance', nodata: 'No data' };
  const percent = (value) => value == null ? '—' : `${Number(value).toFixed(2)}%`;
  const renderStatus = (data) => {
    const overall = data.overall || 'operational';
    const tone = overall === 'operational' ? 'up' : overall === 'degraded' || overall === 'maintenance' ? 'degraded' : 'down';
    summary.innerHTML = `<span class="status-dot status-${tone}"></span><span>${esc(overallLabels[overall] || 'Status unavailable')}</span>`;
    serviceList.innerHTML = (data.monitors || []).map((service) => {
      const status = service.status || 'nodata';
      return `<tr><td>${esc(service.name)}</td><td><span class="service-status ${esc(status)}">${esc(statusLabels[status] || status)}</span></td><td>${percent(service.uptime?.['90d'])}</td><td>${service.latencyMs == null ? '—' : `${esc(service.latencyMs)} ms`}</td></tr>`;
    }).join('') || '<tr><td colspan="4">No services are configured.</td></tr>';
    const updated = document.querySelector('#demo-updated');
    if (updated && data.generatedAt) updated.textContent = `Updated ${new Date(data.generatedAt).toLocaleString()}. Live data from the StatusLite demo.`;
  };
  fetch('demo/status.json', { cache: 'no-store' }).then((response) => {
    if (!response.ok) throw new Error(`Status request failed (${response.status})`);
    return response.json();
  }).then(renderStatus).catch(() => {
    summary.innerHTML = '<span class="status-dot"></span><span>Live status is temporarily unavailable.</span>';
    serviceList.innerHTML = '<tr><td colspan="4">Open the live demo to check current service data.</td></tr>';
  });
}
