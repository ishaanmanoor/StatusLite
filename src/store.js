import fs from 'node:fs';
import path from 'node:path';

const CODE = { up: 1, degraded: 2, down: 0, maintenance: 3 };
const NAME = ['down', 'up', 'degraded', 'maintenance'];

export const day = (t) => new Date(t).toISOString().slice(0, 10);

/**
 * File-backed store. Everything is plain JSON so it can live on a git branch
 * (GitHub Actions mode) or a Docker volume (self-hosted mode).
 *
 *   <dir>/state.json          per-monitor current state + auto incidents
 *   <dir>/history/<id>.json   recent checks + daily rollups
 */
export class Store {
  constructor(dir, { keepChecks = 500, keepDays = 90 } = {}) {
    this.dir = dir;
    this.keepChecks = keepChecks;
    this.keepDays = keepDays;
    fs.mkdirSync(path.join(dir, 'history'), { recursive: true });
    this.state = this.read('state.json', { monitors: {}, incidents: [], ai: {} });
    this.state.monitors ||= {};
    this.state.incidents ||= [];
    this.state.ai ||= {};
    this.cache = new Map();
  }

  read(rel, fallback) {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, rel), 'utf8'));
    } catch {
      return fallback;
    }
  }

  write(rel, data) {
    const file = path.join(this.dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, typeof data === 'string' ? data : JSON.stringify(data, null, 1));
    fs.renameSync(tmp, file);
  }

  history(id) {
    if (!this.cache.has(id)) this.cache.set(id, this.read(`history/${id}.json`, { id, checks: [], days: {} }));
    return this.cache.get(id);
  }

  /** Append a check result and update the daily rollup. */
  record(id, result, t = Date.now()) {
    const h = this.history(id);
    const s = CODE[result.status] ?? 0;
    const entry = { t, s };
    if (result.ms != null) entry.ms = result.ms;
    if (result.code) entry.c = result.code;
    if (result.error) entry.e = String(result.error).slice(0, 200);
    h.checks.push(entry);
    if (h.checks.length > this.keepChecks) h.checks.splice(0, h.checks.length - this.keepChecks);

    const d = (h.days[day(t)] ||= { n: 0, up: 0, deg: 0, down: 0, mnt: 0, ms: 0, msn: 0 });
    d.n++;
    if (result.status === 'up') d.up++;
    else if (result.status === 'degraded') d.deg++;
    else if (result.status === 'maintenance') d.mnt++;
    else d.down++;
    if (result.ms != null) {
      d.ms += result.ms;
      d.msn++;
    }
    const cutoff = day(t - this.keepDays * 86400000);
    for (const k of Object.keys(h.days)) if (k < cutoff) delete h.days[k];
    return entry;
  }

  flush() {
    for (const [id, h] of this.cache) this.write(`history/${id}.json`, h);
    this.write('state.json', this.state);
  }
}

export const statusName = (s) => NAME[s] ?? 'down';

/** Uptime % over the last `days` days (degraded counts as up, maintenance excluded). */
export function uptime(h, days, now = Date.now()) {
  const from = day(now - (days - 1) * 86400000);
  let n = 0;
  let ok = 0;
  for (const [k, d] of Object.entries(h.days || {})) {
    if (k < from) continue;
    n += d.n - (d.mnt || 0);
    ok += d.up + d.deg;
  }
  return n ? Math.round((ok / n) * 100000) / 1000 : null;
}

/** Per-day bars for the last `days` days, oldest first. */
export function dailyBars(h, days = 90, now = Date.now()) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const k = day(now - i * 86400000);
    const d = h.days?.[k];
    if (!d || !d.n) {
      out.push({ date: k, uptime: null, status: 'nodata' });
      continue;
    }
    const counted = d.n - (d.mnt || 0);
    const up = counted ? (d.up + d.deg) / counted : 1;
    let status = 'up';
    if (d.down && up < 0.97) status = 'down';
    else if (d.down || d.deg / d.n > 0.2) status = 'degraded';
    else if (d.mnt && !d.up && !d.deg) status = 'maintenance';
    out.push({
      date: k,
      uptime: Math.round(up * 100000) / 1000,
      avgMs: d.msn ? Math.round(d.ms / d.msn) : null,
      down: d.down,
      degraded: d.deg,
      status,
    });
  }
  return out;
}
