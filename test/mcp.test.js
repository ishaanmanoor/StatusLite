import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMcpServer, resolveStatusUrl, statusSource, safeDataUrl } from '../src/mcp.js';
import { normalizeConfig } from '../src/config.js';
import { serve } from '../src/server.js';

const STATUS = {
  version: 1,
  generatedAt: '2026-12-06T12:00:00.000Z',
  site: { title: 'Acme Status', url: 'https://status.acme.test/' },
  overall: 'partial_outage',
  monitors: [
    { id: 'api', name: 'Public API', group: 'Core', type: 'http', status: 'down', since: '2026-12-06T11:50:00.000Z', latencyMs: null, error: 'HTTP 503', uptime: { '24h': 98.1, '7d': 99.7, '30d': 99.9, '90d': 99.95 }, days: [{ date: '2026-12-06', uptime: 98.1, status: 'down' }], recent: [{ t: 1, ms: 120, s: 1 }, { t: 2, ms: 180, s: 1 }, { t: 3, ms: null, s: 0 }] },
    { id: 'web', name: 'Website', group: 'Core', type: 'http', status: 'up', latencyMs: 90, uptime: { '24h': 100, '7d': 100, '30d': 100, '90d': 100 }, days: [], recent: [] },
  ],
  incidents: [
    { id: 'gh-7', number: 7, title: 'API returning errors', status: 'investigating', severity: 'major', affected: ['api'], affectedNames: ['Public API'], start: '2026-12-06T11:50:00.000Z', html: '<p>We are &lt;looking&gt; into it.</p>', updates: [{ at: '2026-12-06T11:55:00Z', html: '<p>Found the cause.</p>' }] },
    { id: 'old', title: 'Old blip', status: 'resolved', severity: 'minor', affected: ['web'], start: '2026-11-01T00:00:00Z', end: '2026-11-01T00:10:00Z', html: '' },
  ],
  ai: { text: 'The API is down.' },
};

const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });

test('mcp: initialize negotiates protocol and lists read-only tools', async () => {
  const s = createMcpServer({ getStatus: async () => STATUS });
  const init = await s.handle(rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }));
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.ok(init.result.capabilities.tools);
  const unknown = await s.handle(rpc(2, 'initialize', { protocolVersion: '1999-01-01' }));
  assert.equal(unknown.result.protocolVersion, '2025-11-25');
  assert.equal(await s.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const { result } = await s.handle(rpc(3, 'tools/list'));
  const names = result.tools.map((t) => t.name);
  assert.deepEqual(names, ['get_status', 'list_services', 'get_service', 'list_incidents', 'get_incident']);
  assert.ok(result.tools.every((t) => t.annotations.readOnlyHint && t.inputSchema.type === 'object'));
});

test('mcp: tools return useful structured data', async () => {
  const s = createMcpServer({ getStatus: async () => STATUS });
  const call = async (name, args = {}) => (await s.handle(rpc(9, 'tools/call', { name, arguments: args }))).result;

  const st = await call('get_status');
  assert.equal(st.isError, false);
  assert.equal(st.structuredContent.headline, 'Partial outage');
  assert.equal(st.structuredContent.problems[0].id, 'api');
  assert.equal(st.structuredContent.activeIncidents.length, 1);
  assert.equal(JSON.parse(st.content[0].text).overall, 'partial_outage');

  assert.equal((await call('list_services', { status: 'up' })).structuredContent.services.length, 1);
  const svc = (await call('get_service', { service: 'public' })).structuredContent;
  assert.equal(svc.id, 'api');
  assert.equal(svc.latency.samples, 2);
  assert.equal(svc.incidents[0].id, 'gh-7');

  assert.equal((await call('list_incidents', { state: 'resolved' })).structuredContent.incidents[0].id, 'old');
  const inc = (await call('get_incident', { id: '7' })).structuredContent;
  assert.equal(inc.description, 'We are <looking> into it.');
  assert.equal(inc.updates[0].text, 'Found the cause.');

  const bad = await call('get_service', { service: 'nope' });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /Known: api/);
});

test('mcp: errors, resources, batches', async () => {
  const s = createMcpServer({ getStatus: async () => STATUS });
  assert.equal((await s.handle(rpc(1, 'nope/method'))).error.code, -32601);
  assert.equal((await s.handle(rpc(2, 'tools/call', { name: 'rm_rf' }))).error.code, -32602);
  const res = await s.handle(rpc(3, 'resources/read', { uri: 'statuslite://status.json' }));
  assert.equal(JSON.parse(res.result.contents[0].text).overall, 'partial_outage');
  const batch = await s.handle([rpc(4, 'ping'), { jsonrpc: '2.0', method: 'notifications/initialized' }]);
  assert.equal(batch.length, 1);
  assert.deepEqual(batch[0].result, {});
});

test('mcp: resolves a page URL to its live dataUrl', async () => {
  const html = `<html><script id="sl-boot" type="application/json">${JSON.stringify({ dataUrl: 'https://raw.githubusercontent.com/acme/status/status-data/status.json' })}</script></html>`;
  const fakeFetch = async () => ({ ok: true, text: async () => html });
  assert.equal(await resolveStatusUrl('https://status.acme.test', fakeFetch), 'https://raw.githubusercontent.com/acme/status/status-data/status.json');
  const plain = async () => ({ ok: true, text: async () => '<html></html>' });
  assert.equal(await resolveStatusUrl('https://acme.test/status/', plain), 'https://acme.test/status/status.json');
  assert.equal(await resolveStatusUrl('https://x.test/a/status.json', plain), 'https://x.test/a/status.json');
  assert.throws(() => statusSource({}), /--url/);
});

test('mcp: refuses page-supplied data URLs that point at private or foreign hosts', async () => {
  const page = 'https://status.acme.test/';
  assert.equal(safeDataUrl('status.json', page), 'https://status.acme.test/status.json');
  assert.equal(safeDataUrl('https://raw.githubusercontent.com/a/b/status-data/status.json', page), 'https://raw.githubusercontent.com/a/b/status-data/status.json');
  for (const bad of ['http://127.0.0.1:8080/x', 'http://localhost/x', 'http://169.254.169.254/latest', 'http://10.0.0.5/s.json', 'file:///etc/passwd', 'https://evil.test/s.json', 'http://raw.githubusercontent.com/a/b/c']) {
    assert.equal(safeDataUrl(bad, page), null, bad);
  }
  const evil = `<script id="sl-boot" type="application/json">${JSON.stringify({ dataUrl: 'http://127.0.0.1:9/secret' })}</script>`;
  assert.equal(await resolveStatusUrl(page, async () => ({ ok: true, text: async () => evil })), 'https://status.acme.test/status.json');
});

test('mcp: unexpected errors are not echoed to the agent', async () => {
  const orig = console.error;
  console.error = () => {};
  try {
    const s = createMcpServer({ getStatus: async () => { throw new Error('ECONNREFUSED 10.1.2.3:5432 secret-path'); } });
    const r = (await s.handle(rpc(1, 'tools/call', { name: 'get_status', arguments: {} }))).result;
    assert.equal(r.isError, true);
    assert.doesNotMatch(r.content[0].text, /10\.1\.2\.3|secret/);
    const res = await s.handle(rpc(2, 'resources/read', { uri: 'statuslite://status.json' }));
    assert.equal(res.error.message, 'Internal error');
  } finally {
    console.error = orig;
  }
});

test('mcp: stdio CLI end to end', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-mcp-'));
  fs.writeFileSync(path.join(dir, 'status.json'), JSON.stringify(STATUS));
  const child = spawn(process.execPath, ['bin/statuslite.js', 'mcp', '--data', dir], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [];
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      lines.push(JSON.parse(buf.slice(0, i)));
      buf = buf.slice(i + 1);
    }
  });
  const waitFor = async (n) => {
    for (let t = 0; t < 100 && lines.length < n; t++) await new Promise((r) => setTimeout(r, 50));
  };
  child.stdin.write(JSON.stringify(rpc(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } })) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  child.stdin.write(JSON.stringify(rpc(2, 'tools/call', { name: 'get_status', arguments: {} })) + '\n');
  await waitFor(2);
  child.stdin.end();
  await new Promise((r) => child.on('close', r));
  assert.equal(lines.length, 2, 'stdout must contain only protocol messages');
  assert.equal(lines[0].result.serverInfo.name, 'statuslite');
  assert.equal(lines[1].result.structuredContent.overall, 'partial_outage');
});

test('mcp: self-hosted server exposes POST /mcp', async () => {
  const target = http.createServer((req, res) => res.end('ok')).listen(0, '127.0.0.1');
  await new Promise((r) => target.once('listening', r));
  const { config } = normalizeConfig({ monitors: [{ name: 'Local', url: `http://127.0.0.1:${target.address().port}/`, retries: 0 }], github: { issues: false } }, {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-mcp-srv-'));
  const server = await serve(config, { port: 0, host: '127.0.0.1', dataDir: path.join(dir, 'data'), out: path.join(dir, 'site'), env: {} });
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  const post = (body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) });
  try {
    const init = await (await post(rpc(1, 'initialize', { protocolVersion: '2025-03-26' }))).json();
    assert.equal(init.result.protocolVersion, '2025-03-26');
    assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    const st = await (await post(rpc(2, 'tools/call', { name: 'list_services', arguments: {} }))).json();
    assert.equal(st.result.structuredContent.services[0].status, 'up');
    assert.equal((await fetch(url)).status, 405);
    assert.equal((await fetch(url, { method: 'OPTIONS' })).status, 204);
    const page = await (await fetch(url.replace('/mcp', '/'))).text();
    assert.match(page, /"mcpEndpoint":"mcp"/);
  } finally {
    server.close();
    target.close();
  }
});
