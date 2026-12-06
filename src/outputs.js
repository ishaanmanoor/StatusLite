// Machine-readable outputs: SVG badges, Atom/RSS feeds, shields.io endpoints.
import { escapeHtml } from './markdown.js';

const BADGE_COLORS = {
  up: '#2ea44f',
  operational: '#2ea44f',
  degraded: '#d29922',
  partial_outage: '#e16f24',
  major_outage: '#cf222e',
  down: '#cf222e',
  maintenance: '#0969da',
  nodata: '#6e7781',
};

const textWidth = (s) => Math.round([...String(s)].reduce((w, c) => w + (/[ilj.,:|!' ]/.test(c) ? 3.6 : /[A-Z0-9mw%]/.test(c) ? 7.6 : 6.4), 0)) + 10;

export function badge(label, message, colorKey) {
  const color = BADGE_COLORS[colorKey] || colorKey || BADGE_COLORS.nodata;
  const lw = textWidth(label);
  const mw = textWidth(message);
  const L = escapeHtml(label);
  const M = escapeHtml(message);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + mw}" height="20" role="img" aria-label="${L}: ${M}"><title>${L}: ${M}</title><linearGradient id="g" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient><clipPath id="r"><rect width="${lw + mw}" height="20" rx="3" fill="#fff"/></clipPath><g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#555"/><rect x="${lw}" width="${mw}" height="20" fill="${color}"/><rect width="${lw + mw}" height="20" fill="url(#g)"/></g><g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="${lw / 2}" y="14">${L}</text><text x="${lw + mw / 2}" y="14">${M}</text></g></svg>`;
}

const PRETTY = {
  operational: 'operational',
  degraded: 'degraded',
  partial_outage: 'partial outage',
  major_outage: 'major outage',
  maintenance: 'maintenance',
  up: 'up',
  down: 'down',
  nodata: 'no data',
};

/** Returns { 'badges/x.svg': svg, ... } for the overall status and every monitor. */
export function badgeFiles(status) {
  const files = {};
  files['badges/status.svg'] = badge('status', PRETTY[status.overall], status.overall);
  files['badges/status.json'] = JSON.stringify({
    schemaVersion: 1,
    label: 'status',
    message: PRETTY[status.overall],
    color: BADGE_COLORS[status.overall].slice(1),
  });
  for (const m of status.monitors) {
    files[`badges/${m.id}.svg`] = badge(m.name, PRETTY[m.status] || m.status, m.status);
    const u = m.uptime['30d'];
    const uc = u == null ? 'nodata' : u >= 99.9 ? 'up' : u >= 99 ? 'degraded' : 'down';
    files[`badges/${m.id}.json`] = JSON.stringify({
      schemaVersion: 1,
      label: m.name,
      message: PRETTY[m.status] || m.status,
      color: (BADGE_COLORS[m.status] || BADGE_COLORS.nodata).slice(1),
    });
    files[`badges/${m.id}-uptime.json`] = JSON.stringify({
      schemaVersion: 1,
      label: 'uptime 30d',
      message: u == null ? 'n/a' : `${u}%`,
      color: BADGE_COLORS[uc].slice(1),
    });
    files[`badges/${m.id}-uptime.svg`] = badge(`${m.name} uptime`, u == null ? 'n/a' : `${u}%`, uc);
    files[`badges/${m.id}-latency.svg`] = badge(`${m.name} latency`, m.latencyMs == null ? 'n/a' : `${m.latencyMs} ms`, m.latencyMs > 1500 ? 'degraded' : 'up');
  }
  return files;
}

export function atomFeed(status, siteUrl = '') {
  const base = siteUrl.replace(/\/$/, '');
  const entries = status.incidents
    .slice(0, 30)
    .map((i) => {
      const link = i.url || `${base}/#incident/${encodeURIComponent(i.id)}`;
      const updated = i.end || i.start || status.generatedAt;
      return `<entry><id>${escapeHtml(link)}</id><title>${escapeHtml(`[${i.status}] ${i.title}`)}</title><link href="${escapeHtml(link)}"/><updated>${updated}</updated><content type="html">${escapeHtml(i.html || '')}</content></entry>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>${escapeHtml(status.site.title)} incidents</title><id>${escapeHtml(base || 'urn:statuslite')}/feed.xml</id><link href="${escapeHtml(base)}/"/><updated>${status.generatedAt}</updated>${entries}</feed>`;
}

export function rssFeed(status, siteUrl = '') {
  const base = siteUrl.replace(/\/$/, '');
  const items = status.incidents
    .slice(0, 30)
    .map((i) => {
      const link = i.url || `${base}/#incident/${encodeURIComponent(i.id)}`;
      return `<item><title>${escapeHtml(`[${i.status}] ${i.title}`)}</title><link>${escapeHtml(link)}</link><guid isPermaLink="false">${escapeHtml(i.id)}</guid><pubDate>${new Date(i.start || status.generatedAt).toUTCString()}</pubDate><description>${escapeHtml(i.html || '')}</description></item>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>${escapeHtml(status.site.title)} incidents</title><link>${escapeHtml(base)}/</link><description>${escapeHtml(status.site.description)}</description>${items}</channel></rss>`;
}

/** Everything that should be published next to status.json. */
export function publicFiles(status, siteUrl) {
  return {
    'status.json': JSON.stringify(status),
    'api/v1/summary.json': JSON.stringify({
      overall: status.overall,
      generatedAt: status.generatedAt,
      monitors: status.monitors.map(({ id, name, group, status: s, latencyMs, uptime }) => ({ id, name, group, status: s, latencyMs, uptime })),
      activeIncidents: status.incidents.filter((i) => !['resolved', 'completed'].includes(i.status)).map((i) => ({ id: i.id, title: i.title, status: i.status, severity: i.severity })),
    }),
    'feed.xml': atomFeed(status, siteUrl),
    'rss.xml': rssFeed(status, siteUrl),
    ...badgeFiles(status),
  };
}
