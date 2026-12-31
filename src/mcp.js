// Model Context Protocol (MCP) server for StatusLite.
//
// Lets any MCP-capable AI agent (Claude, Cursor, VS Code, Codex, Gemini CLI, ...)
// read a status page: overall health, services, uptime, incidents.
// Read-only and dependency-free. Two transports:
//   - stdio:            `statuslite mcp --url https://status.example.com/`
//   - Streamable HTTP:  POST /mcp on a self-hosted `statuslite serve`
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import readline from 'node:readline';

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'statuslite', title: 'StatusLite status page', version: createRequire(import.meta.url)('../package.json').version };
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const CLOSED = ['resolved', 'completed'];

export class ToolError extends Error {}

const TRUSTED_DATA_HOSTS = new Set(['raw.githubusercontent.com']);
const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:|\[?fe80:)/i;

/**
 * A page may point at its live data elsewhere. Only follow that pointer when it
 * stays on the page's own origin or goes to a known public data host, so a page
 * can't steer the bridge at loopback/intranet addresses.
 */
export function safeDataUrl(candidate, page) {
  let u;
  try {
    u = new URL(candidate, page);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.origin === new URL(page).origin) return u.href;
  if (u.protocol === 'https:' && TRUSTED_DATA_HOSTS.has(u.hostname) && !PRIVATE_HOST.test(u.hostname)) return u.href;
  return null;
}

/* ------------------------------------------------------------------ */
/* Status sources                                                       */
/* ------------------------------------------------------------------ */

/** Find the status.json behind a page URL (reads the page's live dataUrl if it has one). */
export async function resolveStatusUrl(input, fetchImpl = fetch) {
  const url = new URL(input);
  if (url.pathname.endsWith('.json')) return url.href;
  const page = new URL(url.href.endsWith('/') ? url.href : `${url.href}/`);
  try {
    const res = await fetchImpl(page, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'StatusLite-MCP' } });
    if (res.ok) {
      const html = await res.text();
      const m = html.match(/<script id="sl-boot" type="application\/json">([\s\S]*?)<\/script>/);
      if (m) {
        const boot = JSON.parse(m[1]);
        const safe = boot.dataUrl ? safeDataUrl(boot.dataUrl, page.href) : null;
        if (safe) return safe;
      }
    }
  } catch {
    /* fall back below */
  }
  return new URL('status.json', page).href;
}

/**
 * Returns an async () => status function.
 *   { data }  read <dir>/status.json (local checkout or self-hosted data folder)
 *   { repo }  owner/name of a GitHub-hosted StatusLite (reads its status-data branch)
 *   { url }   any StatusLite page URL or status.json URL
 */
export function statusSource({ url, data, repo, ttlMs = 30000, fetchImpl = fetch } = {}) {
  if (data) {
    const file = path.join(data, 'status.json');
    return async () => {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (e) {
        throw new ToolError(`Could not read ${file}: ${e.message}. Run "statuslite check" first.`);
      }
    };
  }
  if (!url && !repo) throw new Error('Pass --url <status page>, --repo <owner/name> or --data <folder>.');
  let resolved = repo ? `https://raw.githubusercontent.com/${repo}/status-data/status.json` : null;
  let cache = null;
  let at = 0;
  return async () => {
    if (cache && Date.now() - at < ttlMs) return cache;
    resolved ||= await resolveStatusUrl(url, fetchImpl);
    const res = await fetchImpl(resolved, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'StatusLite-MCP' } });
    if (!res.ok) throw new ToolError(`Status page answered HTTP ${res.status} for ${resolved}`);
    let json;
    try {
      json = await res.json();
    } catch {
      throw new ToolError(`${resolved} did not return JSON`);
    }
    if (!Array.isArray(json?.monitors)) throw new ToolError(`${resolved} is not a StatusLite status.json`);
    cache = json;
    at = Date.now();
    return json;
  };
}

/* ------------------------------------------------------------------ */
/* Views                                                                */
/* ------------------------------------------------------------------ */

const HEADLINE = {
  operational: 'All systems operational',
  degraded: 'Some systems are degraded',
  partial_outage: 'Partial outage',
  major_outage: 'Major outage',
  maintenance: 'Scheduled maintenance in progress',
};

const plainText = (html = '') =>
  String(html)
    .replace(/<\/(p|h\d|li|blockquote|pre|tr)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const serviceSummary = (m) => ({
  id: m.id,
  name: m.name,
  group: m.group || undefined,
  status: m.status,
  since: m.since,
  latencyMs: m.latencyMs,
  uptime: m.uptime,
  error: m.error || undefined,
});

const incidentSummary = (i) => ({
  id: i.id,
  title: i.title,
  status: i.status,
  severity: i.severity,
  affected: i.affectedNames || i.affected,
  start: i.start,
  end: i.end || null,
  url: i.url || undefined,
});

function findService(status, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) throw new ToolError('Pass "service": an id or name. Call list_services to see them.');
  const exact = status.monitors.find((m) => m.id === q || m.name.toLowerCase() === q);
  if (exact) return exact;
  const partial = status.monitors.filter((m) => m.name.toLowerCase().includes(q) || m.id.includes(q));
  if (partial.length === 1) return partial[0];
  const names = status.monitors.map((m) => `${m.id} (${m.name})`).join(', ');
  throw new ToolError(partial.length ? `"${query}" matches several services: ${partial.map((m) => m.id).join(', ')}` : `No service "${query}". Known: ${names}`);
}

function latencyStats(recent) {
  const ms = recent.map((r) => r.ms).filter((v) => v != null).sort((a, b) => a - b);
  if (!ms.length) return null;
  const pick = (p) => ms[Math.min(ms.length - 1, Math.floor(ms.length * p))];
  return { samples: ms.length, avg: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), p50: pick(0.5), p95: pick(0.95), max: ms.at(-1) };
}

/* ------------------------------------------------------------------ */
/* Tools                                                                */
/* ------------------------------------------------------------------ */

const TOOLS = [
  {
    name: 'get_status',
    title: 'Overall status',
    description: 'Current overall health of the status page: headline, counts by status, services with problems, active incidents and the AI status brief. Start here.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: async (status) => {
      const counts = {};
      for (const m of status.monitors) counts[m.status] = (counts[m.status] || 0) + 1;
      return {
        page: status.site?.title,
        url: status.site?.url || undefined,
        overall: status.overall,
        headline: HEADLINE[status.overall] || status.overall,
        updatedAt: status.generatedAt,
        services: status.monitors.length,
        counts,
        problems: status.monitors.filter((m) => m.status !== 'up').map(serviceSummary),
        activeIncidents: status.incidents.filter((i) => !CLOSED.includes(i.status)).map(incidentSummary),
        aiBrief: status.ai?.text || undefined,
      };
    },
  },
  {
    name: 'list_services',
    title: 'List services',
    description: 'All monitored services with current status, latest response time and uptime (24h/7d/30d/90d). Optionally filter by group or status.',
    inputSchema: {
      type: 'object',
      properties: {
        group: { type: 'string', description: 'Only services in this group (case-insensitive).' },
        status: { type: 'string', enum: ['up', 'degraded', 'down', 'maintenance', 'nodata'], description: 'Only services in this status.' },
      },
      additionalProperties: false,
    },
    run: async (status, args) => {
      let list = status.monitors;
      if (args.group) list = list.filter((m) => (m.group || '').toLowerCase() === String(args.group).toLowerCase());
      if (args.status) list = list.filter((m) => m.status === args.status);
      return { updatedAt: status.generatedAt, services: list.map(serviceSummary) };
    },
  },
  {
    name: 'get_service',
    title: 'Service details',
    description: 'Details for one service: status, uptime, latency statistics over recent checks, TLS certificate days left, and the days in the last 90 that had downtime or degradation.',
    inputSchema: {
      type: 'object',
      properties: { service: { type: 'string', description: 'Service id or name (partial names work if unique).' } },
      required: ['service'],
      additionalProperties: false,
    },
    run: async (status, args) => {
      const m = findService(status, args.service);
      return {
        ...serviceSummary(m),
        description: m.description || undefined,
        type: m.type,
        lastCheck: m.lastCheck,
        sslDaysLeft: m.sslDaysLeft ?? undefined,
        latency: latencyStats(m.recent || []),
        badDays: (m.days || []).filter((d) => d.status === 'down' || d.status === 'degraded'),
        incidents: status.incidents.filter((i) => (i.affected || []).includes(m.id)).slice(0, 10).map(incidentSummary),
      };
    },
  },
  {
    name: 'list_incidents',
    title: 'List incidents',
    description: 'Incidents and maintenance windows from the last 90 days, newest first.',
    inputSchema: {
      type: 'object',
      properties: {
        state: { type: 'string', enum: ['active', 'resolved', 'all'], default: 'all' },
        service: { type: 'string', description: 'Only incidents affecting this service id or name.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
    run: async (status, args) => {
      let list = status.incidents;
      if (args.state === 'active') list = list.filter((i) => !CLOSED.includes(i.status));
      if (args.state === 'resolved') list = list.filter((i) => CLOSED.includes(i.status));
      if (args.service) {
        const m = findService(status, args.service);
        list = list.filter((i) => (i.affected || []).includes(m.id));
      }
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
      return { incidents: list.slice(0, limit).map(incidentSummary) };
    },
  },
  {
    name: 'get_incident',
    title: 'Incident details',
    description: 'Full text of one incident, including its timeline of updates.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Incident id from list_incidents.' } },
      required: ['id'],
      additionalProperties: false,
    },
    run: async (status, args) => {
      const i = status.incidents.find((x) => x.id === args.id || String(x.number) === String(args.id));
      if (!i) throw new ToolError(`No incident "${args.id}". Call list_incidents to see ids.`);
      return {
        ...incidentSummary(i),
        description: plainText(i.html) || i.body || '',
        updates: (i.updates || []).map((u) => ({ at: u.at, text: plainText(u.html) })),
      };
    },
  },
];

const ASK_TOOL = {
  name: 'ask_status',
  title: 'Ask the status page',
  description: "Ask a free-form question; the status page's own AI answers from its monitoring data.",
  inputSchema: {
    type: 'object',
    properties: { question: { type: 'string', maxLength: 500 } },
    required: ['question'],
    additionalProperties: false,
  },
  run: async (status, args, ctx, ask) => ({ answer: await ask(status, String(args.question || ''), ctx) }),
};

/* ------------------------------------------------------------------ */
/* JSON-RPC                                                             */
/* ------------------------------------------------------------------ */

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/**
 * Create a transport-agnostic MCP server.
 * `projectTools` act on the local project and run without a status page. Only pass them over stdio.
 * @param {{ getStatus: () => Promise<object>, ask?: (status, question, ctx) => Promise<string>, projectTools?: object[] }} opts
 */
export function createMcpServer({ getStatus, ask, projectTools = [] } = {}) {
  const tools = [...projectTools, ...TOOLS, ...(ask ? [ASK_TOOL] : [])];
  const publicTools = tools.map(({ name, title, description, inputSchema, annotations = READ_ONLY }) => ({ name, title, description, inputSchema, annotations }));

  async function callTool(params, ctx) {
    const tool = tools.find((t) => t.name === params?.name);
    if (!tool) return { error: [-32602, `Unknown tool: ${params?.name}`] };
    try {
      const status = projectTools.includes(tool) ? null : await getStatus();
      const data = await tool.run(status, params.arguments || {}, ctx, ask);
      return { result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data, isError: false } };
    } catch (e) {
      if (!(e instanceof ToolError)) console.error('[mcp] tool error:', e);
      const msg = e instanceof ToolError ? e.message : 'Internal error while reading the status page.';
      return { result: { content: [{ type: 'text', text: msg }], isError: true } };
    }
  }

  async function handleOne(msg, ctx) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return msg && 'id' in msg && !('method' in msg) ? null : rpcError(msg?.id, -32600, 'Invalid Request');
    }
    const isNotification = !('id' in msg);
    const { id, method, params } = msg;
    let out;
    switch (method) {
      case 'initialize': {
        const requested = params?.protocolVersion;
        out = {
          result: {
            protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
            capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions:
              (projectTools.length ? 'If this project has no status page yet, call setup_status_page. ' : '') +
              'Read-only access to a StatusLite status page. Call get_status first for the overall picture, then get_service or list_incidents for detail. Times are UTC ISO-8601. Uptime values are percentages.',
          },
        };
        break;
      }
      case 'ping':
        out = { result: {} };
        break;
      case 'tools/list':
        out = { result: { tools: publicTools } };
        break;
      case 'tools/call':
        out = await callTool(params, ctx);
        break;
      case 'resources/list':
        out = {
          result: {
            resources: [
              { uri: 'statuslite://status.json', name: 'status.json', title: 'Full status document', mimeType: 'application/json', description: 'Everything the status page shows: services, 90-day bars, recent checks, incidents.' },
            ],
          },
        };
        break;
      case 'resources/templates/list':
        out = { result: { resourceTemplates: [] } };
        break;
      case 'resources/read': {
        if (params?.uri !== 'statuslite://status.json') {
          out = { error: [-32002, `Resource not found: ${params?.uri}`] };
          break;
        }
        try {
          const status = await getStatus();
          out = { result: { contents: [{ uri: params.uri, mimeType: 'application/json', text: JSON.stringify(status) }] } };
        } catch (e) {
          if (!(e instanceof ToolError)) console.error('[mcp] resource error:', e);
          out = { error: [-32603, e instanceof ToolError ? e.message : 'Internal error'] };
        }
        break;
      }
      default:
        if (method.startsWith('notifications/')) return null;
        out = { error: [-32601, `Method not found: ${method}`] };
    }
    if (isNotification) return null;
    return out.error ? rpcError(id, out.error[0], out.error[1]) : { jsonrpc: '2.0', id, result: out.result };
  }

  /** Handle one message or a batch. Returns the response(s), or null when nothing is owed. */
  async function handle(payload, ctx = {}) {
    if (Array.isArray(payload)) {
      const res = (await Promise.all(payload.map((m) => handleOne(m, ctx)))).filter(Boolean);
      return res.length ? res : null;
    }
    return handleOne(payload, ctx);
  }

  return { handle, tools: publicTools };
}

/* ------------------------------------------------------------------ */
/* stdio transport                                                      */
/* ------------------------------------------------------------------ */

export function runStdio(server, { input = process.stdin, output = process.stdout } = {}) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  const write = (obj) => output.write(`${JSON.stringify(obj)}\n`);
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return write(rpcError(null, -32700, 'Parse error'));
    }
    const res = await server.handle(msg);
    if (res) write(res);
  });
  return new Promise((resolve) => rl.on('close', resolve));
}

/* ------------------------------------------------------------------ */
/* Standalone Streamable HTTP transport (for bridging a static page)    */
/* ------------------------------------------------------------------ */

export async function serveHttp(server, { port = 8787, host = '0.0.0.0' } = {}) {
  const { default: http } = await import('node:http');
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id',
  };
  const httpServer = http.createServer(async (req, res) => {
    const reply = (code, body = '', type = 'application/json') => {
      res.writeHead(code, { ...headers, 'content-type': type });
      res.end(body);
    };
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname === '/healthz') return reply(200, '{"ok":true}');
      if (pathname !== '/mcp') return reply(404, '{"error":"MCP endpoint is /mcp"}');
      if (req.method === 'OPTIONS') return reply(204, '', 'text/plain');
      if (req.method !== 'POST') return reply(405, '{"error":"Use POST"}');
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1_000_000) return reply(413, '{"error":"too large"}');
      }
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return reply(400, JSON.stringify(rpcError(null, -32700, 'Parse error')));
      }
      const out = await server.handle(payload, { ip: req.socket.remoteAddress });
      return out ? reply(200, JSON.stringify(out)) : reply(202, '', 'text/plain');
    } catch (e) {
      console.error('[mcp]', e);
      if (!res.headersSent) reply(500, '{"error":"internal error"}');
    }
  });
  await new Promise((r) => httpServer.listen(port, host, r));
  return httpServer;
}
