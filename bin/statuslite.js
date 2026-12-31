#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, buildEnv, slugify } from '../src/config.js';
import { Store } from '../src/store.js';
import { runChecks, handleChanges, buildStatus, gatherIncidents, maybeRefreshBrief } from '../src/engine.js';
import { buildSite, resolveDataUrl, writeFiles } from '../src/build.js';
import { publicFiles } from '../src/outputs.js';
import { aiAvailable, postmortem, weeklyReport, ask } from '../src/ai.js';
import { renderMarkdown } from '../src/markdown.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const HELP = `StatusLite - plug-and-play status pages

Usage: statuslite <command> [options]

Commands
  setup <url> ["Name=url"]  Add a status page to the project you are in (GitHub)
  init                    Create statuslite.config.json in the current folder
  validate                Check the config for mistakes
  check                   Run every monitor once and update the data folder
  build                   Build the static status page
  templates               List the built-in status page templates
  eject [name]            Copy a built-in template into ./my-status-page
  serve                   Run checks on a schedule and serve the page + API (+ /mcp)
  mcp                     MCP server for AI agents. With no source option it works on
                          the current project and can set up its status page
  ai brief                Regenerate the AI status brief
  ai postmortem <id>      Write an AI postmortem for an incident (markdown)
  ai weekly               Write an AI weekly reliability report
  ai ask "<question>"     Ask a question about current status

Options
  --config <file>         Config file (default: statuslite.config.json)
  --data <dir>            Data folder (default: data)
  --out <dir>             Build output (default: dist); eject destination (default: my-status-page)
  --port <n>              Port for serve (default: 3000, or $PORT)
  --title <text>          (setup) title of the status page
  --pages                 (setup) publish to GitHub Pages even if a site may already be there
  --project <dir>         (mcp) project to work on (default: current folder)
  --write                 (ai postmortem) save to incidents/<id>-postmortem.md
  --url <page>            (mcp) any StatusLite page or status.json URL
  --repo <owner/name>     (mcp) a GitHub-hosted StatusLite repo (reads status-data)
  --http                  (mcp) serve Streamable HTTP on --port (default 8787) instead of stdio
`;

const FLAGS = new Set(['help', 'http', 'pages', 'showcase', 'write']);

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (FLAGS.has(key) || next === undefined || next.startsWith('--')) args[key] = true;
      else args[key] = argv[++i];
    } else args._.push(a);
  }
  return args;
}

function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function load(args) {
  const { config, errors } = loadConfig(args.config || 'statuslite.config.json');
  if (errors.length) {
    console.error('Config problems:\n  - ' + errors.join('\n  - '));
    process.exit(1);
  }
  return config;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [cmd, sub, ...rest] = args.help ? ['help'] : args._;
  const env = buildEnv();
  const dataDir = args.data || 'data';

  switch (cmd) {
    case 'setup': {
      const { setupProject, describe } = await import('../src/setup.js');
      const services = [sub, ...rest].filter(Boolean);
      return console.log(describe(await setupProject({ services, title: args.title, pages: args.pages })));
    }
    case 'init': {
      const target = path.resolve(args.config || 'statuslite.config.json');
      if (fs.existsSync(target)) return console.log(`${path.basename(target)} already exists.`);
      fs.copyFileSync(path.join(ROOT, 'examples', 'minimal.config.json'), target);
      return console.log(`Created ${path.basename(target)}. Edit the monitors, then run: statuslite serve`);
    }
    case 'validate': {
      const { config, errors } = loadConfig(args.config || 'statuslite.config.json');
      if (errors.length) {
        console.error('✗ ' + errors.join('\n✗ '));
        process.exit(1);
      }
      return console.log(`✓ Config OK: ${config.monitors.length} monitors, AI ${aiAvailable(config, env) ? 'ready' : 'off (no key)'}.`);
    }
    case 'check': {
      const cfg = load(args);
      const store = new Store(dataDir, cfg.storage);
      const incidents = await gatherIncidents(cfg, { env });
      const { changes } = await runChecks(cfg, store, { incidents, force: true });
      await handleChanges(cfg, store, changes, { env, siteUrl: cfg.site.url });
      const status = buildStatus(cfg, store, { incidents });
      await maybeRefreshBrief(cfg, store, status, env);
      store.flush();
      writeFiles(dataDir, publicFiles(status, cfg.site.url));
      for (const m of status.monitors) {
        console.log(`${m.status.padEnd(11)} ${String(m.latencyMs ?? '-').padStart(5)} ms  ${m.name}${m.error ? `  (${m.error})` : ''}`);
      }
      const meaningful = changes.filter((c) => !(c.from === null && c.to === 'up'));
      console.log(`overall: ${status.overall}; ${meaningful.length} change(s)`);
      setOutput('changed', meaningful.length ? 'true' : 'false');
      setOutput('overall', status.overall);
      return;
    }
    case 'build': {
      const cfg = load(args);
      const store = new Store(dataDir, cfg.storage);
      const incidents = await gatherIncidents(cfg, { env });
      const status = buildStatus(cfg, store, { incidents });
      const showcase = args.showcase === true || env.STATUSLITE_SHOWCASE === 'true';
      const { out } = buildSite(cfg, status, { out: args.out || 'dist', showcase, dataUrl: resolveDataUrl(cfg, env) });
      return console.log(`Built ${out}/ (${status.monitors.length} monitors, overall ${status.overall})`);
    }
    case 'templates': {
      const { BUILTIN_TEMPLATES } = await import('../src/config.js');
      for (const name of BUILTIN_TEMPLATES) console.log(name);
      return;
    }
    case 'eject': {
      const { BUILTIN_TEMPLATES } = await import('../src/config.js');
      const cfg = load(args);
      const name = sub || cfg.site.template || 'default';
      if (!BUILTIN_TEMPLATES.includes(name)) {
        console.error(`Unknown built-in template "${name}". Choose: ${BUILTIN_TEMPLATES.join(', ')}`);
        process.exit(1);
      }
      const target = path.resolve(args.out || 'my-status-page');
      if (fs.existsSync(target)) {
        console.error(`Destination already exists: ${target}`);
        process.exit(1);
      }
      const templateDir = path.join(ROOT, 'templates', name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.cpSync(templateDir, target, { recursive: true, errorOnExist: true, force: false });
      fs.copyFileSync(path.join(ROOT, 'templates', 'app.js'), path.join(target, 'app.js'));
      fs.copyFileSync(path.join(ROOT, 'templates', 'statusview.js'), path.join(target, 'statusview.js'));
      fs.copyFileSync(path.join(ROOT, 'templates', 'favicon.svg'), path.join(target, 'favicon.svg'));
      console.log(`Copied ${name} template to ${path.relative(process.cwd(), target) || '.'}.`);
      console.log(`Set site.template in your config to "${path.relative(process.cwd(), target).replaceAll('\\', '/') || '.'}" to use it.`);
      return;
    }
    case 'serve': {
      const cfg = load(args);
      const { serve } = await import('../src/server.js');
      await serve(cfg, { port: Number(args.port || env.PORT || 3000), dataDir, env });
      return;
    }
    case 'mcp': {
      const { statusSource, createMcpServer, runStdio, serveHttp } = await import('../src/mcp.js');
      const source = { url: args.url, repo: args.repo, data: args.data };
      if (!source.url && !source.repo && !source.data && fs.existsSync(path.join('data', 'status.json'))) source.data = 'data';
      const fromProject = !source.url && !source.repo && !source.data && !args.http;
      const project = fromProject && (await import('../src/setup.js'));
      const dir = path.resolve(args.project || '.');
      const server = createMcpServer(
        project ? { getStatus: project.projectStatus(dir), projectTools: project.projectTools(dir) } : { getStatus: statusSource(source) },
      );
      if (args.http) {
        const port = Number(args.port || env.PORT || 8787);
        await serveHttp(server, { port });
        // stderr: stdout is reserved for the protocol in stdio mode, keep the habit here too.
        console.error(`StatusLite MCP (Streamable HTTP) on http://localhost:${port}/mcp`);
        return;
      }
      console.error(`StatusLite MCP server ready (stdio) for ${source.url || source.repo || source.data || dir}`);
      await runStdio(server);
      return;
    }
    case 'ai': {
      const cfg = load(args);
      if (!aiAvailable(cfg, env)) {
        console.error(`AI is off. Set ${cfg.ai.apiKeyEnv || 'ANTHROPIC_API_KEY'}, or choose another ai.provider in the config.`);
        process.exit(1);
      }
      const store = new Store(dataDir, cfg.storage);
      const incidents = await gatherIncidents(cfg, { env });
      const status = buildStatus(cfg, store, { incidents });
      if (sub === 'brief') {
        store.state.ai = { ...store.state.ai, fingerprint: null };
        await maybeRefreshBrief(cfg, store, status, env);
        store.flush();
        writeFiles(dataDir, publicFiles(status, cfg.site.url));
        return console.log(status.ai?.text || 'No brief generated.');
      }
      if (sub === 'postmortem') {
        const id = rest[0];
        const inc = status.incidents.find((i) => i.id === id || String(i.number) === String(id)) || (!id && status.incidents[0]);
        if (!inc) {
          console.error(`No incident "${id}". Known: ${status.incidents.map((i) => i.id).join(', ') || 'none'}`);
          process.exit(1);
        }
        const from = Date.parse(inc.start) - 3600000;
        const to = inc.end ? Date.parse(inc.end) + 3600000 : Date.now();
        const ids = inc.affected.length ? inc.affected : cfg.monitors.map((m) => m.id);
        const checks = Object.fromEntries(ids.map((m) => [m, store.history(m).checks.filter((c) => c.t >= from && c.t <= to)]));
        const md = await postmortem(cfg, inc, status, checks, env);
        if (args.write) {
          const file = path.join('incidents', `${slugify(inc.id)}-postmortem.md`);
          fs.mkdirSync('incidents', { recursive: true });
          const fm = `---\ntitle: "Postmortem: ${inc.title.replace(/"/g, "'")}"\nstatus: resolved\nseverity: ${inc.severity === 'maintenance' ? 'minor' : inc.severity}\naffected: [${inc.affected.join(', ')}]\nstart: ${inc.start}\nend: ${inc.end || new Date().toISOString()}\n---\n\n`;
          fs.writeFileSync(file, fm + md + '\n\n> Drafted by AI from monitoring data and reviewed by the team.\n');
          console.log(`Wrote ${file}`);
          setOutput('file', file);
        } else console.log(md);
        return;
      }
      if (sub === 'weekly') {
        const md = await weeklyReport(cfg, status, env);
        const stamp = new Date().toISOString().slice(0, 10);
        store.state.ai = { ...store.state.ai, weekly: { generatedAt: new Date().toISOString(), html: renderMarkdown(md), path: `reports/weekly-${stamp}.md` } };
        store.write(`reports/weekly-${stamp}.md`, `# Weekly reliability report (${stamp})\n\n${md}\n`);
        store.flush();
        writeFiles(dataDir, publicFiles(buildStatus(cfg, store, { incidents }), cfg.site.url));
        return console.log(md);
      }
      if (sub === 'ask') {
        const q = rest.join(' ');
        if (!q) {
          console.error('Usage: statuslite ai ask "why was the API slow yesterday?"');
          process.exit(1);
        }
        return console.log(await ask(cfg, status, q, env));
      }
      console.error('Usage: statuslite ai <brief|postmortem|weekly|ask>');
      process.exit(1);
    }
    case undefined:
    case 'help':
    case '--help':
      return console.log(HELP);
    default:
      console.error(`Unknown command "${cmd}".\n\n${HELP}`);
      process.exit(1);
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
