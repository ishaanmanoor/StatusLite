import fs from 'node:fs';
import path from 'node:path';
import { renderMarkdown } from './markdown.js';

const STATUSES = ['investigating', 'identified', 'monitoring', 'resolved', 'scheduled', 'in_progress', 'completed'];
const SEVERITIES = ['minor', 'major', 'critical', 'maintenance'];

function parseValue(v) {
  const s = v.trim();
  if (s.startsWith('[') && s.endsWith(']')) {
    return s
      .slice(1, -1)
      .split(',')
      .map((x) => parseValue(x))
      .filter((x) => x !== '');
  }
  if (/^(['"]).*\1$/.test(s)) return s.slice(1, -1);
  if (s === 'true' || s === 'false') return s === 'true';
  return s;
}

/** Parse a `---` front-matter block (flat YAML subset). */
export function parseFrontMatter(src) {
  const text = String(src).replace(/\r\n?/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: text };
  const data = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (kv) data[kv[1]] = parseValue(kv[2].replace(/\s+#.*$/, ''));
  }
  return { data, body: m[2] };
}

const iso = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** Load incidents/*.md written by humans (or by `statuslite ai postmortem`). */
export function loadIncidents(dir = 'incidents') {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && !f.startsWith('_') && f.toLowerCase() !== 'readme.md')
    .map((f) => {
      const { data, body } = parseFrontMatter(fs.readFileSync(path.join(dir, f), 'utf8'));
      const severity = SEVERITIES.includes(data.severity) ? data.severity : 'minor';
      let status = STATUSES.includes(data.status) ? data.status : 'investigating';
      const start = iso(data.start || data.started);
      const end = iso(data.end || data.resolved);
      if (severity === 'maintenance') {
        const now = Date.now();
        if (start && end) status = now < Date.parse(start) ? 'scheduled' : now > Date.parse(end) ? 'completed' : 'in_progress';
      }
      return {
        id: f.replace(/\.md$/, ''),
        source: 'file',
        title: data.title || f,
        status,
        severity,
        affected: [].concat(data.affected || []),
        start,
        end,
        body: body.trim(),
        html: renderMarkdown(body),
      };
    })
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));
}

export const isActive = (inc) => !['resolved', 'completed'].includes(inc.status) && inc.severity !== 'maintenance';

export function isMaintenanceNow(inc, now = Date.now()) {
  return inc.severity === 'maintenance' && inc.start && inc.end && now >= Date.parse(inc.start) && now <= Date.parse(inc.end);
}
