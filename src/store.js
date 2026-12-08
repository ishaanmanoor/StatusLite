import fs from 'node:fs';
import path from 'node:path';

const CODE = { up: 1, degraded: 2, down: 0, maintenance: 3 };
const NAME = ['down', 'up', 'degraded', 'maintenance'];

const formatters = new Map();

/** The calendar date (YYYY-MM-DD) of time `t` in time zone `tz`. Days start at local midnight. */
export const day = (t, tz = 'UTC') => {
  if (!tz || tz === 'UTC') return new Date(t).toISOString().slice(0, 10);
  let f = formatters.get(tz);
  if (!f) formatters.set(tz, (f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })));
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};

/** Move a YYYY-MM-DD date by whole calendar days (safe across daylight-saving changes). */
export const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** True when `tz` is a time zone name this runtime understands, such as Europe/Berlin. */
export const validTimeZone = (tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/**
 * File-backed store. Everything is plain JSON so it can live on a git branch
 * (GitHub Actions mode) or a Docker volume (self-hosted mode).
 *
 *   <dir>/state.json          per-monitor current state + auto incidents
 *   <dir>/history/<id>.json   recent checks + daily rollups
 */
export class Store {
  constructor(dir, { keepChecks = 500, keepDays = 90, timezone = 'UTC' } = {}) {
    this.dir = dir;
    this.timezone = timezone;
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

    const d = (h.days[day(t, this.timezone)] ||= { n: 0, up: 0, deg: 0, down: 0, mnt: 0, ms: 0, msn: 0 });
    d.n++;
    if (result.status === 'up') d.up++;
    else if (result.status === 'degraded') d.deg++;
    else if (result.status === 'maintenance') d.mnt++;
    else d.down++;
    if (result.ms != null) {
      d.ms += result.ms;
      d.msn++;
    }
    const cutoff = addDays(day(t, this.timezone), -this.keepDays);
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
export function uptime(h, days, now = Date.now(), tz = 'UTC') {
  const from = addDays(day(now, tz), -(days - 1));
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
export function dailyBars(h, days = 90, now = Date.now(), tz = 'UTC') {
  const out = [];
  const today = day(now, tz);
  for (let i = days - 1; i >= 0; i--) {
    const k = addDays(today, -i);
    const d = h.days?.[k];
    if (!d || !d.n) {
      out.push({ date: k, uptime: null, status: 'nodata' });
      continue;
    }
    const counted = d.n - (d.mnt || 0);
    const up = counted ? (d.up + d.deg) / counted : 1;
    // Like a status bar: each day shows the worst thing detected that day.
    // Any failed check (an outage) makes the bar red, any slow one amber.
    let status = 'up';
    if (d.down) status = 'down';
    else if (d.deg) status = 'degraded';
    else if (d.mnt) status = 'maintenance';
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
