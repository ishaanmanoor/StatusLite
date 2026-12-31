import fs from 'node:fs';
import path from 'node:path';
import { validTimeZone } from './store.js';

/** Templates shipped in templates/<name>/. */
export const BUILTIN_TEMPLATES = ['default', 'classic', 'hosted', 'minimal', 'dashboard', 'heatmap', 'table', 'journal'];
// Removed designs. Pages that still name one are built with the default template.
export const RETIRED_TEMPLATES = ['terminal', 'brutalist', 'playful', 'retro95', 'receipt', 'departures'];

/** Hosted AI services that speak the OpenAI chat API. Each needs its key and an ai.model. */
export const AI_PROVIDERS = {
  openai: { baseUrl: 'https://api.openai.com/v1', key: 'OPENAI_API_KEY' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', key: 'GEMINI_API_KEY' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', key: 'OPENROUTER_API_KEY' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', key: 'GROQ_API_KEY' },
  mistral: { baseUrl: 'https://api.mistral.ai/v1', key: 'MISTRAL_API_KEY' },
  deepseek: { baseUrl: 'https://api.deepseek.com', key: 'DEEPSEEK_API_KEY' },
  xai: { baseUrl: 'https://api.x.ai/v1', key: 'XAI_API_KEY' },
};

export const DEFAULTS = {
  timezone: 'UTC',
  site: {
    title: 'Status',
    description: 'Live status and incident history.',
    url: '',
    logo: '',
    favicon: '',
    template: 'default',
    css: '',
    head: '',
    theme: 'light',
    accent: '',
    links: [],
    cname: '',
    footer: '',
    dataUrl: 'auto',
    refreshSeconds: 60,
  },
  defaults: {
    type: 'http',
    interval: 60,
    timeout: 10000,
    retries: 1,
    degradedMs: 2000,
    sslWarnDays: 14,
  },
  monitors: [],
  maintenance: [],
  notifications: [],
  github: { issues: true, label: 'incident', assignees: [], trustedBots: [] },
  ai: {
    enabled: true,
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    effort: 'medium',
    summary: true,
    summaryEveryMinutes: 60,
    publicAsk: false,
    baseUrl: '',
    apiKeyEnv: '',
  },
  storage: { keepChecks: 500, keepDays: 90 },
  mcp: { enabled: true },
};

const VALID_TYPES = new Set(['http', 'tcp', 'dns']);

/** Merge env + the JSON blob of GitHub secrets Actions passes in (STATUSLITE_SECRETS). */
export function buildEnv(env = process.env) {
  const out = { ...env };
  if (env.STATUSLITE_SECRETS) {
    try {
      const secrets = JSON.parse(env.STATUSLITE_SECRETS);
      for (const [k, v] of Object.entries(secrets)) if (!out[k]) out[k] = v;
    } catch {
      /* ignore malformed blob */
    }
  }
  return out;
}

/** Replace ${NAME} with env values, recursively. Unknown names become ''. */
export function interpolate(value, env) {
  if (typeof value === 'string') {
    return value.replace(/\$\{([A-Z0-9_]+)\}/gi, (_, name) => (env[name] ?? ''));
  }
  if (Array.isArray(value)) return value.map((v) => interpolate(v, env));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolate(v, env)]));
  }
  return value;
}

export function slugify(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Validate a raw config and return { config, errors }. Never throws. */
export function normalizeConfig(raw, env = buildEnv()) {
  const errors = [];
  const cfg = {
    timezone: raw.timezone || DEFAULTS.timezone,
    site: { ...DEFAULTS.site, ...(raw.site || {}) },
    defaults: { ...DEFAULTS.defaults, ...(raw.defaults || {}) },
    maintenance: Array.isArray(raw.maintenance) ? raw.maintenance : [],
    notifications: interpolate(Array.isArray(raw.notifications) ? raw.notifications : [], env),
    github: { ...DEFAULTS.github, ...(raw.github || {}) },
    ai: { ...DEFAULTS.ai, ...(raw.ai || {}) },
    storage: { ...DEFAULTS.storage, ...(raw.storage || {}) },
    mcp: { ...DEFAULTS.mcp, ...(raw.mcp || {}) },
    monitors: [],
  };

  const seen = new Set();
  (Array.isArray(raw.monitors) ? raw.monitors : []).forEach((m, i) => {
    const where = `monitors[${i}]`;
    if (!m || typeof m !== 'object') return errors.push(`${where}: must be an object`);
    if (!m.name) errors.push(`${where}: "name" is required`);
    const mon = interpolate({ ...cfg.defaults, ...m }, env);
    mon.id = m.id ? slugify(m.id) : slugify(m.name || `monitor-${i}`);
    mon.group = m.group || '';
    if (!VALID_TYPES.has(mon.type)) errors.push(`${where}: unknown type "${mon.type}" (use http, tcp or dns)`);
    if (mon.type === 'http') {
      try {
        const u = new URL(mon.url);
        if (!/^https?:$/.test(u.protocol)) throw new Error();
        if (u.username || u.password) errors.push(`${where}: "url" can't contain a username or password. Send them in an Authorization header instead`);
      } catch {
        errors.push(`${where}: "url" must be a valid http(s) URL`);
      }
    }
    if (mon.type === 'tcp' && (!mon.host || !mon.port)) errors.push(`${where}: tcp monitors need "host" and "port"`);
    if (mon.type === 'dns' && !mon.hostname) errors.push(`${where}: dns monitors need "hostname"`);
    if (seen.has(mon.id)) errors.push(`${where}: duplicate id "${mon.id}"`);
    seen.add(mon.id);
    cfg.monitors.push(mon);
  });

  if (!cfg.monitors.length) errors.push('monitors: add at least one monitor');
  if (!validTimeZone(cfg.timezone)) {
    errors.push(`timezone: "${cfg.timezone}" is not a time zone name (use one such as UTC, Europe/London or America/New_York)`);
    cfg.timezone = 'UTC';
  }
  cfg.storage.timezone = cfg.timezone;
  if (!['auto', 'light', 'dark'].includes(cfg.site.theme)) errors.push('site.theme: use auto, light or dark');
  if (cfg.site.accent && !/^#[0-9a-f]{3,8}$/i.test(cfg.site.accent)) errors.push('site.accent: use a hex colour such as #2557c4, or leave it empty for the template default');
  const tpl = cfg.site.template || 'default';
  if (![...BUILTIN_TEMPLATES, ...RETIRED_TEMPLATES].includes(tpl) && !fs.existsSync(path.join(path.resolve(tpl), 'index.html'))) {
    errors.push(`site.template: "${tpl}" is not one of ${BUILTIN_TEMPLATES.join(', ')} and is not a folder with an index.html (run "statuslite eject" to create one)`);
  }
  if (cfg.site.css && !fs.existsSync(path.resolve(cfg.site.css))) errors.push(`site.css: file not found: ${cfg.site.css}`);
  if (typeof cfg.site.head !== 'string') errors.push('site.head: must be a string of HTML');
  const hosted = Object.hasOwn(AI_PROVIDERS, cfg.ai.provider) && AI_PROVIDERS[cfg.ai.provider];
  if (hosted) {
    cfg.ai.baseUrl ||= hosted.baseUrl;
    cfg.ai.apiKeyEnv ||= hosted.key;
    if (!raw.ai.model) errors.push(`ai.model: name the ${cfg.ai.provider} model to use`);
  } else if (!['anthropic', 'openai-compatible'].includes(cfg.ai.provider)) {
    errors.push(`ai.provider: use anthropic, ${Object.keys(AI_PROVIDERS).join(', ')} or openai-compatible`);
  }
  return { config: cfg, errors };
}

export function loadConfig(file = 'statuslite.config.json', env = buildEnv()) {
  const full = path.resolve(file);
  if (!fs.existsSync(full)) {
    throw new Error(`Config not found: ${full}. Run "statuslite init" to create one.`);
  }
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (e) {
    throw new Error(`Could not parse ${file}: ${e.message}`);
  }
  return normalizeConfig(raw, env);
}
