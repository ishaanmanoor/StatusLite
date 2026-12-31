import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeConfig, interpolate, buildEnv } from '../src/config.js';
import { statusMatcher, runCheck, getPath } from '../src/checks.js';
import { Store, uptime, dailyBars } from '../src/store.js';
import { parseFrontMatter, loadIncidents } from '../src/incidents.js';
import { renderMarkdown } from '../src/markdown.js';
import { buildStatus, runChecks, configMaintenance } from '../src/engine.js';
import { badge, publicFiles } from '../src/outputs.js';
import { buildSite } from '../src/build.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-'));

test('config: defaults, ids and validation', () => {
  const { config, errors } = normalizeConfig({ monitors: [{ name: 'My API', url: 'https://x.test' }] }, {});
  assert.deepEqual(errors, []);
  assert.equal(config.monitors[0].id, 'my-api');
  assert.equal(config.monitors[0].type, 'http');
  assert.equal(config.ai.model, 'claude-opus-5-5');

  const bad = normalizeConfig({ monitors: [{ name: 'a', url: 'ftp://x' }, { name: 'a', type: 'tcp' }] }, {});
  assert.ok(bad.errors.some((e) => e.includes('valid http')));
  assert.ok(bad.errors.some((e) => e.includes('duplicate')));
  assert.ok(bad.errors.some((e) => e.includes('host')));
});

test('config: ${SECRET} interpolation and Actions secrets blob', () => {
  const env = buildEnv({ STATUSLITE_SECRETS: JSON.stringify({ TOKEN: 'abc' }), OTHER: 'x' });
  assert.equal(interpolate('Bearer ${TOKEN}', env), 'Bearer abc');
  assert.equal(interpolate('${MISSING}', env), '');
  assert.deepEqual(interpolate({ a: ['${OTHER}'] }, env), { a: ['x'] });
});

test('checks: status matcher and json path', () => {
  const m = statusMatcher(['200-299', '3xx', 418]);
  assert.ok(m(204) && m(301) && m(418));
  assert.ok(!m(404) && !m(500));
  assert.equal(getPath({ a: { b: [{ c: 'ok' }] } }, 'a.b.0.c'), 'ok');
});

test('checks: real http server (up, keyword, down, degraded)', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/slow') return setTimeout(() => res.end('ok'), 120);
    if (req.url === '/fail') return res.writeHead(503).end('nope');
    res.setHeader('content-type', 'application/json');
    res.end('{"status":"ok","msg":"hello world"}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const mon = (extra) => ({ type: 'http', timeout: 3000, retries: 0, degradedMs: 2000, sslWarnDays: 0, ...extra });
  try {
    assert.equal((await runCheck(mon({ url: `${base}/` }))).status, 'up');
    assert.equal((await runCheck(mon({ url: `${base}/`, expect: { keyword: 'hello' } }))).status, 'up');
    assert.equal((await runCheck(mon({ url: `${base}/`, expect: { keyword: 'missing' } }))).status, 'down');
    assert.equal((await runCheck(mon({ url: `${base}/`, expect: { json: { path: 'status', equals: 'ok' } } }))).status, 'up');
    const fail = await runCheck(mon({ url: `${base}/fail` }));
    assert.equal(fail.status, 'down');
    assert.equal(fail.code, 503);
    assert.equal((await runCheck(mon({ url: `${base}/slow`, degradedMs: 50 }))).status, 'degraded');
    assert.equal((await runCheck(mon({ url: 'http://127.0.0.1:1/', timeout: 1000 }))).status, 'down');
  } finally {
    server.close();
  }
});

test('checks: tcp', async () => {
  const server = http.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const r = await runCheck({ type: 'tcp', host: '127.0.0.1', port: server.address().port, timeout: 2000, retries: 0, degradedMs: 2000 });
  assert.equal(r.status, 'up');
  server.close();
});

test('store: uptime and daily bars', () => {
  const s = new Store(tmp());
  const now = Date.UTC(2026, 0, 10, 12);
  for (let i = 0; i < 99; i++) s.record('x', { status: 'up', ms: 100 }, now - i * 60000);
  s.record('x', { status: 'down', error: 'boom' }, now);
  const h = s.history('x');
  assert.equal(uptime(h, 1, now), 99);
  const bars = dailyBars(h, 90, now);
  assert.equal(bars.length, 90);
  assert.equal(bars.at(-1).status, 'down', 'one outage in a day turns that day red');
  assert.equal(bars[0].status, 'nodata');
  s.record('y', { status: 'up', ms: 100 }, now - 60000);
  s.record('y', { status: 'degraded', ms: 4000 }, now);
  assert.equal(dailyBars(s.history('y'), 1, now)[0].status, 'degraded', 'a slow check turns the day amber');
  s.record('z', { status: 'up', ms: 100 }, now - 60000);
  s.record('z', { status: 'maintenance' }, now);
  assert.equal(dailyBars(s.history('z'), 1, now)[0].status, 'maintenance');
  s.flush();
  assert.ok(fs.existsSync(path.join(s.dir, 'history', 'x.json')));
});

test('incidents: front matter + markdown files', () => {
  const { data, body } = parseFrontMatter('---\ntitle: "API down"\naffected: [api, web]\nstatus: resolved # done\n---\nHello');
  assert.equal(data.title, 'API down');
  assert.deepEqual(data.affected, ['api', 'web']);
  assert.equal(data.status, 'resolved');
  assert.equal(body, 'Hello');

  const dir = tmp();
  fs.writeFileSync(path.join(dir, '2026-01-01-api.md'), '---\ntitle: API slow\nseverity: minor\nstatus: monitoring\nstarted: 2026-01-01T10:00:00Z\n---\nWe are **watching**.');
  const [inc] = loadIncidents(dir);
  assert.equal(inc.title, 'API slow');
  assert.equal(inc.status, 'monitoring');
  assert.match(inc.html, /<strong>watching<\/strong>/);
});

test('markdown: escapes html and unsafe links', () => {
  const html = renderMarkdown('<script>alert(1)</script>\n\n[x](javascript:alert(1)) [ok](https://a.test)');
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('href="https://a.test"'));
});

test('engine: end to end check -> status -> site', async () => {
  const server = http.createServer((req, res) => res.end('fine')).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { config } = normalizeConfig(
    {
      site: { title: 'Test <Status>' },
      monitors: [
        { name: 'Local', url: `http://127.0.0.1:${server.address().port}/`, retries: 0 },
        { name: 'Dead', url: 'http://127.0.0.1:1/', retries: 0, timeout: 1000 },
      ],
      maintenance: [{ title: 'Upgrade', start: '2020-01-01T00:00:00Z', end: '2020-01-01T01:00:00Z' }],
    },
    {},
  );
  const store = new Store(tmp());
  const { changes } = await runChecks(config, store);
  server.close();
  assert.equal(changes.length, 2);
  const status = buildStatus(config, store, { incidents: configMaintenance(config) });
  assert.equal(status.overall, 'major_outage');
  assert.equal(status.monitors.find((m) => m.id === 'dead').status, 'down');
  assert.equal(status.incidents[0].status, 'completed');
  assert.ok(!JSON.stringify(status).includes('127.0.0.1'), 'monitor URLs must not leak');

  const files = publicFiles(status, 'https://status.test/');
  assert.ok(files['badges/status.svg'].startsWith('<svg'));
  assert.ok(files['feed.xml'].includes('<feed'));

  const out = tmp();
  buildSite(config, status, { out });
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.ok(html.includes('Test &lt;Status&gt;'));
  assert.ok(!html.includes('{{'));
  assert.ok(fs.existsSync(path.join(out, 'app.js')));
});

test('badge renders valid svg', () => {
  assert.match(badge('api', 'up', 'up'), /^<svg[^>]+width="\d+"/);
});

test('days start at midnight in the configured time zone', async () => {
  const { day, addDays } = await import('../src/store.js');
  const t = Date.parse('2026-12-07T01:24:00Z'); // 7:24 PM on Dec 6 in Chicago
  assert.equal(day(t), '2026-12-07');
  assert.equal(day(t, 'America/Chicago'), '2026-12-06');
  assert.equal(addDays('2026-03-08', -1), '2026-03-07');
  const s = new Store(tmp(), { timezone: 'America/Chicago' });
  s.record('x', { status: 'up', ms: 50 }, t);
  const bars = dailyBars(s.history('x'), 3, t, 'America/Chicago');
  assert.deepEqual(bars.map((b) => b.date), ['2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(bars[2].status, 'up');
  const { errors } = normalizeConfig({ timezone: 'Mars/Base', monitors: [{ name: 'a', url: 'https://a.example' }] }, {});
  assert.ok(errors.some((e) => e.startsWith('timezone:')));
});

test('website: every page has the shared menu and no dead internal links', () => {
  const out = tmp();
  const { config } = normalizeConfig({ monitors: [{ name: 'A', url: 'https://a.example' }] }, {});
  buildSite(config, buildStatus(config, new Store(tmp())), { out, showcase: true });
  let menu;
  for (const page of fs.readdirSync('website').filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(out, page), 'utf8');
    const nav = html.match(/<nav aria-label="Main">([\s\S]*?)<\/nav>/)[1];
    const items = [...nav.matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]);
    assert.ok(items.length > 3, page);
    assert.deepEqual(items, (menu ??= items), page);
    for (const [, url] of html.matchAll(/(?:href|src)="(?!https?:|#|data:)([^"?#]+)/g)) assert.ok(fs.existsSync(path.join(out, url)), `${page} links to missing ${url}`);
    for (const [, id] of html.matchAll(/href="docs\.html#([\w-]+)"/g)) assert.ok(fs.existsSync(path.join(out, 'docs', `${id}.md`)), `${page} links to missing doc ${id}`);
  }
});

test('demo pages only link back, and removed template names use the default', () => {
  const out = tmp();
  const { config, errors } = normalizeConfig({ site: { template: 'receipt' }, monitors: [{ name: 'A', url: 'https://a.example' }] }, {});
  assert.deepEqual(errors, []);
  buildSite(config, buildStatus(config, new Store(tmp())), { out, showcase: true });
  const boot = (page) => JSON.parse(fs.readFileSync(path.join(out, page, 'index.html'), 'utf8').match(/type="application\/json">(.*?)<\/script>/s)[1]);
  assert.deepEqual(boot('demo').site.links, [{ label: 'Back to site', url: '../' }]);
  assert.deepEqual(boot('preview/table').site.links, [{ label: 'Back to templates', url: '../../templates.html' }]);
  assert.match(fs.readFileSync(path.join(out, 'demo', 'index.html'), 'utf8'), /StatusLite template: default|id="groups"/);
  assert.ok(normalizeConfig({ site: { template: 'nope' }, monitors: [{ name: 'A', url: 'https://a.example' }] }, {}).errors.some((e) => e.startsWith('site.template')));
});
