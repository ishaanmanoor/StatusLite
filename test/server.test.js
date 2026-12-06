import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeConfig } from '../src/config.js';
import { serve } from '../src/server.js';

test('self-hosted server serves page, API, badges and blocks traversal', async () => {
  const target = http.createServer((req, res) => res.end('ok')).listen(0, '127.0.0.1');
  await new Promise((r) => target.once('listening', r));
  const { config } = normalizeConfig({ monitors: [{ name: 'Local', url: `http://127.0.0.1:${target.address().port}/`, retries: 0 }], github: { issues: false } }, {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-srv-'));
  const server = await serve(config, { port: 0, host: '127.0.0.1', dataDir: path.join(dir, 'data'), out: path.join(dir, 'site'), env: {} });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Status<\/title>/);
    const status = await (await fetch(`${base}/api/v1/status`)).json();
    assert.equal(status.monitors[0].status, 'up');
    assert.equal((await fetch(`${base}/badges/local.svg`)).headers.get('content-type'), 'image/svg+xml');
    assert.equal((await fetch(`${base}/api/v1/monitors/local/history`)).status, 200);
    assert.equal((await fetch(`${base}/api/v1/ask`, { method: 'POST', body: '{}' })).status, 404);
    assert.notEqual((await fetch(`${base}/..%2f..%2fpackage.json`)).status, 200);
  } finally {
    server.close();
    target.close();
  }
});

test('server survives malformed URLs and prototype paths', async () => {
  const { config } = normalizeConfig({ monitors: [{ name: 'X', type: 'tcp', host: '127.0.0.1', port: 1, retries: 0, timeout: 500 }], github: { issues: false } }, {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-srv2-'));
  const server = await serve(config, { port: 0, host: '127.0.0.1', dataDir: path.join(dir, 'data'), out: path.join(dir, 'site'), env: {} });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/%E0%A4%A`)).status, 400);
    assert.equal((await fetch(`${base}/constructor`)).status, 404);
    assert.equal((await fetch(`${base}/healthz`)).status, 200);
  } finally {
    server.close();
  }
});
