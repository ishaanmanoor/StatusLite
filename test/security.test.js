// One test per finding of the December 2026 security audit, plus the hosted AI providers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { AI_PROVIDERS, normalizeConfig } from '../src/config.js';
import { runCheck } from '../src/checks.js';
import { aiAvailable, complete } from '../src/ai.js';
import { serve } from '../src/server.js';
import { setupProject, workflow } from '../src/setup.js';

const listen = (handler, host = '127.0.0.1') => new Promise((r) => {
  const s = http.createServer(handler).listen(0, host, () => r({ port: s.address().port, close: () => s.close() }));
});
const monitor = (over) => ({ type: 'http', timeout: 3000, retries: 0, degradedMs: 2000, sslWarnDays: 0, ...over });

test('security: published errors never contain the address, headers or expected text', async () => {
  const web = await listen((_, res) => res.end('hello'));
  try {
    const url = `http://127.0.0.1:${web.port}/`;
    const bad = [
      { url: `http://admin:SECRET@127.0.0.1:${web.port}/` },
      { url, headers: { authorization: 'Bearer SECRET\nx' } },
      { url, expect: { keyword: 'SECRET' } },
    ];
    for (const m of bad) {
      const r = await runCheck(monitor(m));
      assert.equal(r.status, 'down');
      assert.doesNotMatch(r.error, /SECRET|admin/);
    }
  } finally {
    web.close();
  }
  const { errors } = normalizeConfig({ monitors: [{ name: 'A', url: 'https://admin:SECRET@a.test' }] }, {});
  assert.match(errors[0], /username or password/);
  assert.doesNotMatch(errors[0], /SECRET/);
});

test("security: a redirect to another site doesn't get the monitor's headers", async () => {
  const seen = [];
  const other = await listen((req, res) => { seen.push(req.headers['x-api-key']); res.end('ok'); });
  const site = await listen((req, res) => {
    if (req.url === '/away') return res.writeHead(302, { location: `http://127.0.0.1:${other.port}/` }).end();
    if (req.url === '/here') return res.writeHead(302, { location: '/end' }).end();
    if (req.url === '/loop') return res.writeHead(302, { location: '/loop' }).end();
    seen.push(req.headers['x-api-key']);
    res.end('ok');
  });
  try {
    const check = (p) => runCheck(monitor({ url: `http://127.0.0.1:${site.port}${p}`, headers: { 'x-api-key': 'k' } }));
    assert.equal((await check('/away')).status, 'up');
    assert.equal((await check('/here')).status, 'up');
    assert.deepEqual(seen, [undefined, 'k']);
    assert.equal((await check('/loop')).error, 'Too many redirects');
  } finally {
    site.close();
    other.close();
  }
});

test('ai: hosted providers use their own key and need a model', async () => {
  let got;
  const api = await listen((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => {
      got = { url: req.url, auth: req.headers.authorization, body: JSON.parse(body) };
      res.end(JSON.stringify({ model: 'm-1', choices: [{ message: { content: ' All good. ' } }] }));
    });
  });
  const config = (ai) => normalizeConfig({ monitors: [{ name: 'A', url: 'https://a.test' }], ai }, {});
  try {
    for (const [provider, { key, baseUrl }] of Object.entries(AI_PROVIDERS)) {
      assert.match(config({ provider }).errors[0], /ai\.model/);
      assert.equal(config({ provider, model: 'm' }).config.ai.baseUrl, baseUrl);
      const { config: cfg, errors } = config({ provider, model: 'm', baseUrl: `http://127.0.0.1:${api.port}/v1` });
      assert.deepEqual(errors, []);
      assert.equal(aiAvailable(cfg, { ANTHROPIC_API_KEY: 'x' }), false);
      assert.equal(aiAvailable(cfg, { [key]: 'k' }), true);
      assert.deepEqual(await complete(cfg, { prompt: 'hi', maxTokens: 9 }, { [key]: 'k' }), { text: 'All good.', model: 'm-1' });
      assert.equal(got.url, '/v1/chat/completions');
      assert.equal(got.auth, 'Bearer k');
      assert.equal(got.body[provider === 'openai' ? 'max_completion_tokens' : 'max_tokens'], 9);
      for (const f of ['.github/workflows/monitor.yml', '.github/workflows/ai-report.yml']) assert.ok(fs.readFileSync(f, 'utf8').includes(`secrets.${key} }}`), `${f} passes ${key}`);
      assert.ok(workflow({ branch: 'main', publish: true }).includes(`secrets.${key} }}`));
    }
    const { config: cfg } = config({ provider: 'openai', model: 'm', baseUrl: `http://127.0.0.1:${api.port}` });
    await assert.rejects(complete(cfg, { prompt: 'hi' }, { OPENAI_API_KEY: 'SECRET\nx' }), (e) => !/SECRET/.test(e.message));
  } finally {
    api.close();
  }
  assert.match(config({ provider: 'constructor', model: 'm' }).errors[0], /ai\.provider/);
});

test('security: public AI questions have a limit per address and in total', { skip: process.platform === 'darwin' && 'needs several loopback addresses' }, async () => {
  const api = await listen((_, res) => res.end(JSON.stringify({ choices: [{ message: { content: 'Yes.' } }] })));
  const { config } = normalizeConfig({
    monitors: [{ name: 'A', url: `http://127.0.0.1:${api.port}/`, sslWarnDays: 0 }],
    ai: { provider: 'openai', model: 'm', baseUrl: `http://127.0.0.1:${api.port}`, publicAsk: true, summary: false },
  }, {});
  const server = await serve(config, { port: 0, host: '127.0.0.1', dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-')), env: { OPENAI_API_KEY: 'k' } });
  const ask = (n) => new Promise((resolve, reject) => {
    http.request({ port: server.address().port, host: '127.0.0.1', localAddress: `127.0.0.${n}`, method: 'POST', path: '/api/v1/ask', agent: false }, (res) => { res.resume(); resolve(res.statusCode); })
      .on('error', reject).end('{"question":"up?"}');
  });
  try {
    const codes = [];
    for (let n = 2; n < 24; n++) codes.push(...(await Promise.all(Array.from({ length: 6 }, () => ask(n)))));
    assert.equal(codes.slice(0, 6).filter((c) => c === 200).length, 5);
    assert.equal(codes.filter((c) => c === 200).length, 100);
    assert.ok(codes.slice(-6).every((c) => c === 429));
  } finally {
    server.close();
    api.close();
  }
});

test("security: setup doesn't run a git.exe from the project", { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-'));
  execFileSync('git', ['init', '-q', dir]);
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'where.exe'), path.join(dir, 'git.exe'));
  const saved = process.env.NoDefaultCurrentDirectoryInExePath;
  delete process.env.NoDefaultCurrentDirectoryInExePath;
  try {
    assert.equal((await setupProject({ dir, services: ['https://acme.com'] })).files.length, 3);
  } finally {
    if (saved !== undefined) process.env.NoDefaultCurrentDirectoryInExePath = saved;
  }
});
