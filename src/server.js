// Self-hosted mode: one Node process runs the checks on their own intervals,
// serves the status page, a JSON API, badges, feeds and (optionally) AI Q&A.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Store } from './store.js';
import { runChecks, handleChanges, buildStatus, gatherIncidents, maybeRefreshBrief } from './engine.js';
import { buildSite } from './build.js';
import { publicFiles } from './outputs.js';
import { aiAvailable, ask } from './ai.js';
import { createMcpServer } from './mcp.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export async function serve(cfg, { port = 3000, host = '0.0.0.0', dataDir = 'data', out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-')), 'site'), env = process.env } = {}) {
  const store = new Store(dataDir, cfg.storage);
  let incidents = await gatherIncidents(cfg, { env });
  let status = buildStatus(cfg, store, { incidents });
  let files = publicFiles(status, cfg.site.url);
  const askEnabled = cfg.ai.publicAsk && aiAvailable(cfg, env);
  const mcpEnabled = cfg.mcp.enabled !== false;
  let mcp = null;

  const rebuild = () => {
    status = buildStatus(cfg, store, { incidents });
    files = publicFiles(status, cfg.site.url);
    buildSite(cfg, status, { out, dataUrl: 'status.json', askEndpoint: askEnabled ? 'api/v1/ask' : '', mcpEndpoint: mcpEnabled ? 'mcp' : '' });
  };
  rebuild();

  let running = false;
  const tick = async (force = false) => {
    if (running) return;
    running = true;
    try {
      const { changes, checked } = await runChecks(cfg, store, { incidents, force });
      if (checked) {
        await handleChanges(cfg, store, changes, { env, siteUrl: cfg.site.url });
        status = buildStatus(cfg, store, { incidents });
        await maybeRefreshBrief(cfg, store, status, env);
        store.flush();
        rebuild();
        for (const c of changes) console.log(`[check] ${c.monitor.name}: ${c.from ?? 'new'} -> ${c.to}`);
      }
    } catch (e) {
      console.error('[check] run failed:', e);
    } finally {
      running = false;
    }
  };
  await tick(true);
  const minInterval = Math.max(10, Math.min(...cfg.monitors.map((m) => m.interval)));
  setInterval(() => tick(false), Math.min(minInterval, 30) * 1000).unref?.();
  setInterval(async () => {
    incidents = await gatherIncidents(cfg, { env });
  }, 120000).unref?.();

  // Questions cost money: 5 a minute per address, and 100 an hour from everyone together.
  let asked = [];
  const limited = (ip) => {
    const now = Date.now();
    asked = asked.filter((q) => now - q.t < 3600000);
    if (asked.length >= 100 || asked.filter((q) => q.ip === ip && now - q.t < 60000).length >= 5) return true;
    asked.push({ t: now, ip });
    return false;
  };

  mcp = createMcpServer({
    getStatus: async () => status,
    ask: askEnabled
      ? async (st, question, ctx) => {
          if (limited(ctx.ip)) return 'Too many questions from this client; try again in a minute.';
          return ask(cfg, st, question, env);
        }
      : undefined,
  });

  const send = (res, code, body, type = TYPES['.json'], extra = {}) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', ...extra });
    res.end(body);
  };

  const handler = async (req, res) => {
    let url;
    let p;
    try {
      url = new URL(req.url, 'http://localhost');
      p = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, 'Bad request', 'text/plain');
    }
    const cors = { 'access-control-allow-origin': '*' };

    if (p === '/mcp' && mcpEnabled) {
      const mcpCors = {
        ...cors,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id',
        'access-control-expose-headers': 'mcp-session-id',
      };
      if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain', mcpCors);
      if (req.method !== 'POST') return send(res, 405, '{"error":"Use POST (Streamable HTTP, JSON responses)"}', TYPES['.json'], { ...mcpCors, allow: 'POST, OPTIONS' });
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1_000_000) return send(res, 413, '{"error":"too large"}', TYPES['.json'], mcpCors);
      }
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return send(res, 400, JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }), TYPES['.json'], mcpCors);
      }
      const reply = await mcp.handle(payload, { ip: req.socket.remoteAddress });
      if (!reply) return send(res, 202, '', 'text/plain', mcpCors);
      return send(res, 200, JSON.stringify(reply), TYPES['.json'], mcpCors);
    }
    if (p === '/healthz') return send(res, 200, JSON.stringify({ ok: true, monitors: cfg.monitors.length }));
    if (p === '/api/v1/status' || p === '/status.json') return send(res, 200, files['status.json'], TYPES['.json'], cors);
    if (p === '/api/v1/summary' || p === '/api/v1/summary.json') return send(res, 200, files['api/v1/summary.json'], TYPES['.json'], cors);
    const hist = p.match(/^\/api\/v1\/monitors\/([\w-]+)\/history$/);
    if (hist) {
      if (!cfg.monitors.some((m) => m.id === hist[1])) return send(res, 404, '{"error":"unknown monitor"}');
      return send(res, 200, JSON.stringify(store.history(hist[1])), TYPES['.json'], cors);
    }
    if (p === '/api/v1/ask' && req.method === 'POST') {
      if (!askEnabled) return send(res, 404, '{"error":"AI Q&A is disabled"}');
      if (limited(req.socket.remoteAddress)) return send(res, 429, '{"error":"Too many questions, slow down."}');
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 4000) return send(res, 413, '{"error":"too large"}');
      }
      try {
        const { question } = JSON.parse(raw || '{}');
        if (!question || typeof question !== 'string') return send(res, 400, '{"error":"question required"}');
        const answer = await ask(cfg, status, question, env);
        return send(res, 200, JSON.stringify({ answer }));
      } catch (e) {
        console.warn('[ai] ask failed:', e.message);
        return send(res, 502, '{"error":"AI unavailable"}');
      }
    }
    const key = p.replace(/^\/+/, '');
    if (Object.hasOwn(files, key) && typeof files[key] === 'string') return send(res, 200, files[key], TYPES[path.extname(key)] || 'text/plain', cors);

    if (p.endsWith('/')) p += 'index.html';
    const rootDir = path.resolve(out);
    const file = path.resolve(rootDir, `.${path.posix.normalize(p)}`);
    if (!file.startsWith(rootDir + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'Not found', 'text/plain');
      send(res, 200, buf, TYPES[path.extname(file)] || 'application/octet-stream');
    });
  };

  const server = http.createServer((req, res) => {
    handler(req, res).catch((e) => {
      console.error('[http]', e);
      if (!res.headersSent) send(res, 500, '{"error":"internal error"}');
      else res.end();
    });
  });

  await new Promise((r) => server.listen(port, host, r));
  console.log(`StatusLite is serving ${cfg.monitors.length} monitors on http://localhost:${server.address().port}`);
  return server;
}
