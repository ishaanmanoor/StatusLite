import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setupProject, toMonitor, projectTools, projectStatus, describe } from '../src/setup.js';
import { createMcpServer } from '../src/mcp.js';

const api = (info) => async () => ({ ok: !!info, json: async () => info });
const CONFIG = 'statuslite/statuslite.config.json';
const WORKFLOW = '.github/workflows/statuslite.yml';

function project(remote = 'https://github.com/Acme/shop.git') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'statuslite-setup-'));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  if (remote) execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: dir });
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  return { dir, read, config: () => JSON.parse(read(CONFIG)) };
}

test('setup: adds a config and workflow, and running it again only adds services', async () => {
  const p = project();
  const fetchImpl = api({ has_pages: false, default_branch: 'trunk' });
  const r = await setupProject({ dir: p.dir, services: ['https://acme.com', 'DB=tcp://db.acme.com:5432'], fetchImpl });
  assert.deepEqual(r.files, ['statuslite/.gitignore', CONFIG, WORKFLOW]);
  assert.equal(r.url, 'https://acme.github.io/shop/');
  assert.deepEqual(p.config().monitors, [{ name: 'acme.com', url: 'https://acme.com' }, { name: 'DB', type: 'tcp', host: 'db.acme.com', port: 5432 }]);
  assert.equal(p.config().github.label, 'status-page');
  assert.match(p.read(WORKFLOW), /branches: \['trunk'\][\s\S]*deploy-pages/);
  assert.match(describe(r), /settings\/pages/);

  const edited = { ...p.config(), timezone: 'Europe/Berlin' };
  fs.writeFileSync(path.join(p.dir, CONFIG), JSON.stringify(edited));
  fs.appendFileSync(path.join(p.dir, WORKFLOW), '# mine\n');
  const again = await setupProject({ dir: p.dir, services: ['https://acme.com', 'API=https://api.acme.com/?a=b'], fetchImpl });
  assert.deepEqual(again.files, [CONFIG]);
  assert.deepEqual(again.added, ['API']);
  assert.equal(p.config().timezone, 'Europe/Berlin');
  assert.match(p.read(WORKFLOW), /# mine/);
  assert.deepEqual((await setupProject({ dir: p.dir, fetchImpl })).files, []);
});

test('setup: never deploys over a Pages site unless told to', async () => {
  const services = ['https://acme.com'];
  const cases = { used: [api({ has_pages: true })], unknown: [api(null)] };
  for (const [pages, [fetchImpl]] of Object.entries(cases)) {
    const p = project();
    const r = await setupProject({ dir: p.dir, services, fetchImpl });
    assert.equal(r.pages, pages);
    assert.equal(r.url, '');
    assert.doesNotMatch(p.read(WORKFLOW), /deploy-pages|upload-pages/);
    assert.match(describe(r), /check: 'false'/);
    await setupProject({ dir: p.dir, pages: true, fetchImpl });
    assert.match(p.read(WORKFLOW), /deploy-pages/);
  }
  const p = project();
  fs.mkdirSync(path.join(p.dir, '.github/workflows'), { recursive: true });
  fs.writeFileSync(path.join(p.dir, '.github/workflows/docs.yml'), 'uses: actions/deploy-pages@v5');
  assert.equal((await setupProject({ dir: p.dir, services, fetchImpl: api({ has_pages: false }) })).pages, 'used');
});

test('setup: bad input is refused before anything is written', async () => {
  const p = project();
  const bad = [[], ['acme.com'], ['ftp://acme.com'], ['tcp://acme.com'], ['https://evil.test/?k=${ANTHROPIC_API_KEY}'], ['A=https://a.test', 'A=https://b.test']];
  for (const services of bad) await assert.rejects(setupProject({ dir: p.dir, services, fetchImpl: api(null) }), undefined, String(services));
  assert.ok(!fs.existsSync(path.join(p.dir, 'statuslite')) && !fs.existsSync(path.join(p.dir, '.github')));
  await assert.rejects(setupProject({ dir: os.tmpdir(), services: ['https://acme.com'] }), /not a git repository/);
  await assert.rejects(setupProject({ dir: project('https://gitlab.com/a/b.git').dir, services: ['https://acme.com'] }), /not on GitHub/);
  assert.deepEqual(toMonitor('dns://acme.com'), { name: 'acme.com', type: 'dns', hostname: 'acme.com' });
});

test('setup: an agent can set up and check a project over MCP', async () => {
  const web = http.createServer((_, res) => res.end('ok')).listen(0);
  await new Promise((r) => web.once('listening', r));
  try {
    const p = project('');
    const s = createMcpServer({ getStatus: projectStatus(p.dir), projectTools: projectTools(p.dir) });
    const call = async (name, args = {}) => (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
    assert.match((await call('check_services')).content[0].text, /setup_status_page/);
    assert.match((await call('get_status')).content[0].text, /no GitHub remote/);
    const r = await call('setup_status_page', { services: [{ name: 'Web', url: `http://127.0.0.1:${web.address().port}` }] });
    assert.equal(r.isError, false);
    assert.equal((await call('check_services')).structuredContent.services[0].status, 'up');
    assert.equal(s.tools.find((t) => t.name === 'setup_status_page').annotations.readOnlyHint, false);
    // Read-only servers, including every HTTP one, are created without these tools.
    assert.ok(!createMcpServer({ getStatus: async () => ({}) }).tools.some((t) => t.name === 'setup_status_page'));
  } finally {
    web.close();
  }
});
