// Adds a status page to a project that already exists: one folder with the config
// and one workflow that calls the StatusLite action. Used by `statuslite setup` and
// by the MCP server when it runs inside a project.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { AI_PROVIDERS, loadConfig, normalizeConfig } from './config.js';
import { runCheck } from './checks.js';
import { statusSource, ToolError } from './mcp.js';

const ACTION = 'ishaanmanoor/StatusLite@v1';
const DOCS = 'https://ishaanmanoor.github.io/StatusLite/docs.html#github-actions';
const CONFIG = 'statuslite/statuslite.config.json';
const WORKFLOW = '.github/workflows/statuslite.yml';

// Windows looks for programs in the working directory first, so a project could bring its own
// git.exe. Run from Node's folder and point git at the project instead.
const git = (dir, ...args) => {
  try {
    return execFileSync('git', ['-C', path.resolve(dir), ...args], { cwd: path.dirname(process.execPath), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

function findProject(dir) {
  const root = git(dir, 'rev-parse', '--show-toplevel');
  if (!root) throw new ToolError(`${path.resolve(dir)} is not a git repository. Run this inside your project.`);
  const remote = git(root, 'remote', 'get-url', 'origin');
  const repo = remote.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] || '';
  if (remote && !repo) throw new ToolError('This project is not on GitHub, which runs the checks. To run StatusLite on your own server instead, see https://ishaanmanoor.github.io/StatusLite/docs.html#self-hosting');
  return { root, repo };
}

/** "https://acme.com", "API=https://api.acme.com/health", "Database=tcp://db.acme.com:5432" or { name, url } -> monitor */
export function toMonitor(service, taken = []) {
  let { name, url } = typeof service === 'string' ? { url: service } : service;
  const named = typeof service === 'string' && service.match(/^(?![a-z]+:\/\/)([^=]+)=(.+)$/i);
  if (named) [, name, url] = named;
  // Setup input can come from an agent. ${NAME} would put local environment values into requests.
  if (/\$\{/.test(`${name}${url}`)) throw new ToolError(`Secrets can't be used here. Add them to ${CONFIG} yourself after setup.`);
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new ToolError(`"${url}" is not a full address. Use one like https://acme.com, tcp://db.acme.com:5432 or dns://acme.com`);
  }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  name = name?.trim() || (taken.includes(host) ? host + u.pathname : host);
  if (taken.includes(name)) throw new ToolError(`Nothing was changed. There is already a service called "${name}". Give this one another name, for example "${name} 2=${url}"`);
  if (/^https?:$/.test(u.protocol)) return { name, url };
  if (u.protocol === 'tcp:' && host && u.port) return { name, type: 'tcp', host, port: Number(u.port) };
  if (u.protocol === 'dns:' && host) return { name, type: 'dns', hostname: host };
  throw new ToolError(`"${url}" can't be checked. Use an address like https://acme.com, tcp://db.acme.com:5432 or dns://acme.com`);
}

const pagesUrl = (owner, name) => `https://${owner}.github.io/${name.toLowerCase() === `${owner}.github.io` ? '' : `${name}/`}`;
const address = (m) => m.url || `${m.type}:${m.host || m.hostname}:${m.port || ''}`;

/**
 * A repository has one Pages site and deploying replaces it, so look for one first.
 * Returns { pages: 'free' | 'used' | 'unknown', branch }.
 */
async function inspectRepo({ root, repo }, fetchImpl) {
  let branch = git(root, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, '');
  const workflows = path.join(root, '.github', 'workflows');
  const deploys = fs.existsSync(workflows) && fs.readdirSync(workflows)
    .filter((f) => /\.ya?ml$/.test(f) && f !== path.basename(WORKFLOW))
    .some((f) => /deploy-pages|gh-pages|github-pages/.test(fs.readFileSync(path.join(workflows, f), 'utf8')));
  let pages = deploys || /\.github\.io$/i.test(repo) || fs.existsSync(path.join(root, 'CNAME')) || git(root, 'branch', '-r', '--list', 'origin/gh-pages') ? 'used' : '';
  if (repo && !(pages && branch)) {
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    const info = await fetchImpl(`https://api.github.com/repos/${repo}`, {
      headers: { 'user-agent': 'StatusLite', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(8000),
    }).then((r) => (r.ok ? r.json() : null), () => null);
    pages ||= info ? (info.has_pages ? 'used' : 'free') : 'unknown';
    branch ||= info?.default_branch;
  }
  return { pages: pages || 'free', branch: branch || git(root, 'branch', '--show-current') || 'main' };
}

export function workflow({ branch, publish }) {
  const when = "github.event_name != 'schedule' || CHANGED == 'true'";
  return `# Checks the services in ${CONFIG}${publish ? ' and publishes the status page' : ''}.
# Created by "statuslite setup". Docs: ${DOCS}
name: Status page

on:
  schedule:
    - cron: '*/5 * * * *' # GitHub's minimum. Runs often start much later than this.
  workflow_dispatch:
  push:
    branches: ['${branch.replaceAll("'", "''")}']
    paths: ['statuslite/**', '${WORKFLOW}']

permissions:
  contents: read

concurrency:
  group: statuslite
  cancel-in-progress: false

jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write # save results to the status-data branch
      issues: write # open and close outage issues
    outputs:
      changed: \${{ steps.status.outputs.changed }}
    steps:
      - uses: actions/checkout@v7
      - id: status
        uses: ${ACTION}
        env:
          # Optional. Add any of these as repository secrets to use them in the config as \${NAME}.
          ANTHROPIC_API_KEY: \${{ secrets.ANTHROPIC_API_KEY }}
${Object.values(AI_PROVIDERS).map((p) => `          ${p.key}: \${{ secrets.${p.key} }}\n`).join('')}          SLACK_WEBHOOK_URL: \${{ secrets.SLACK_WEBHOOK_URL }}
          DISCORD_WEBHOOK_URL: \${{ secrets.DISCORD_WEBHOOK_URL }}
          TEAMS_WEBHOOK_URL: \${{ secrets.TEAMS_WEBHOOK_URL }}
          TELEGRAM_BOT_TOKEN: \${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: \${{ secrets.TELEGRAM_CHAT_ID }}
          STATUSLITE_SECRETS: \${{ secrets.STATUSLITE_SECRETS }}
${publish ? `      - uses: actions/upload-pages-artifact@v5
        if: ${when.replace('CHANGED', 'steps.status.outputs.changed')}
        with:
          path: \${{ steps.status.outputs.page }}

  deploy:
    needs: check
    if: ${when.replace('CHANGED', 'needs.check.outputs.changed')}
    runs-on: ubuntu-latest
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v5
` : ''}`;
}

/** Create or extend the status page setup. Safe to run again: it only adds what is missing. */
export async function setupProject({ dir = '.', services = [], title, pages: force = false, fetchImpl = fetch } = {}) {
  const project = findProject(dir);
  const { root, repo } = project;
  const configFile = path.join(root, CONFIG);
  const workflowFile = path.join(root, WORKFLOW);
  const existing = fs.existsSync(configFile);
  let raw;
  try {
    raw = existing ? JSON.parse(fs.readFileSync(configFile, 'utf8')) : {};
  } catch (e) {
    throw new ToolError(`Could not parse ${CONFIG}: ${e.message}`);
  }
  const monitors = [...(raw.monitors || [])];
  const added = [];
  for (const s of services) {
    if (monitors.some((x) => address(x) === address(toMonitor(s)))) continue;
    const m = toMonitor(s, monitors.map((x) => x.name));
    monitors.push(m);
    added.push(m.name);
  }
  if (!monitors.length) throw new ToolError('List at least one service to watch, for example: statuslite setup https://acme.com "API=https://api.acme.com/health"');
  // Only monitors matter here: file paths in an existing config are relative to its own folder.
  const errors = normalizeConfig({ ...raw, monitors }, {}).errors.filter((e) => e.startsWith('monitors'));
  if (errors.length) throw new ToolError(`Nothing was changed. ${errors.join('; ')}`);

  const { pages, branch } = await inspectRepo(project, fetchImpl);
  const current = fs.existsSync(workflowFile) ? fs.readFileSync(workflowFile, 'utf8').replace(/\r\n/g, '\n') : null;
  const publish = force || (current ? /actions\/deploy-pages/.test(current) : pages === 'free');
  const [owner, name] = repo.split('/');
  const files = [];
  const write = (rel, content) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
    files.push(rel);
  };

  if (!existing) {
    raw = {
      $schema: 'https://raw.githubusercontent.com/ishaanmanoor/StatusLite/main/schema/config.schema.json',
      site: { title: title || `${name || path.basename(root)} status`, url: publish && repo ? pagesUrl(owner.toLowerCase(), name) : '' },
      // Its own label, so issues the project already calls "incident" stay off the public page.
      github: { label: 'status-page' },
    };
    write('statuslite/.gitignore', 'data/\ndist/\n');
  } else if (title) raw.site = { ...raw.site, title };
  if (!existing || added.length || title) write(CONFIG, `${JSON.stringify({ ...raw, monitors }, null, 2)}\n`);
  // Replace a workflow only when --pages asks for it and nobody has edited the file.
  if (current === null || (publish && current === workflow({ branch, publish: false }))) write(WORKFLOW, workflow({ branch, publish }));
  else if (force && !/actions\/deploy-pages/.test(current)) throw new ToolError(`${WORKFLOW} has been edited, so it was left alone. Delete it and run setup again to publish to GitHub Pages.`);

  return { repo, files, added, services: monitors.map((m) => m.name), publish, pages, url: publish ? raw.site?.url || '' : '', nextSteps: nextSteps({ repo, files, publish, pages }) };
}

function nextSteps({ repo, files, publish, pages }) {
  if (!files.length) return [];
  const steps = [];
  const isNew = files.includes(WORKFLOW);
  if (!repo) steps.push('Create a GitHub repository for this project and add it as the origin remote.');
  if (isNew && publish) steps.push(`Turn on GitHub Pages: ${repo ? `https://github.com/${repo}/settings/pages` : 'Settings, then Pages'}, and set Source to "GitHub Actions".`);
  steps.push(`Commit and push: git add ${files.map((f) => f.replace(/^statuslite\/.*/, 'statuslite')).filter((f, i, a) => a.indexOf(f) === i).join(' ')} && git commit -m "Update status page" && git push`);
  if (isNew && !publish) {
    steps.push(
      `${pages === 'used' ? 'This repository already has a GitHub Pages site' : 'Setup could not tell whether this repository already has a GitHub Pages site'}, and publishing the status page there would replace it. So checks will run, but the page is not published yet. ` +
        `To add it to your site, put this step in the workflow that builds the site, before the upload, with _site changed to your build folder:\n\n      - uses: ${ACTION}\n        with:\n          check: 'false'\n          out: _site/status\n\n   If you don't need the existing site, run setup again with the pages option (--pages).`,
    );
  }
  return steps;
}

export function describe(r) {
  if (!r.files.length) return `Nothing to change. Watching: ${r.services.join(', ')}`;
  return [
    `Wrote ${r.files.join(', ')}`,
    `Watching: ${r.services.join(', ')}`,
    '\nWhat to do next',
    ...r.nextSteps.map((s, i) => `${i + 1}. ${s}`),
    ...(r.url ? [`\nYour page will be at ${r.url}`] : []),
  ].join('\n');
}

/** Try every configured service once from this machine. Saves nothing. */
export async function checkServices(dir = '.') {
  const file = path.join(findProject(dir).root, CONFIG);
  if (!fs.existsSync(file)) throw new ToolError('This project has no status page yet. Call setup_status_page first.');
  const { config, errors } = loadConfig(file);
  const broken = errors.filter((e) => e.startsWith('monitors'));
  if (broken.length) throw new ToolError(broken.join('; '));
  return Promise.all(config.monitors.map(async (m) => {
    const { status, ms, code, error } = await runCheck(m);
    return { name: m.name, status, latencyMs: ms, code, error };
  }));
}

/** Reads the project's own published status, found through its GitHub remote. */
export function projectStatus(dir = '.', fetchImpl = fetch) {
  const sources = new Map();
  return async () => {
    const { repo } = findProject(dir);
    if (!repo) throw new ToolError('This project has no GitHub remote, so there is no published status to read yet.');
    if (!sources.has(repo)) sources.set(repo, statusSource({ repo, fetchImpl }));
    try {
      return await sources.get(repo)();
    } catch (e) {
      if (/HTTP 404/.test(e.message)) throw new ToolError(`${repo} has no status data that can be read. Either the first check hasn't run (call setup_status_page if the project isn't set up), or the repository is private.`);
      throw e;
    }
  };
}

export const projectTools = (dir) => [
  {
    name: 'setup_status_page',
    title: 'Set up a status page',
    description:
      'Add a StatusLite status page to this project, or add services to the one it has. Writes statuslite/statuslite.config.json and .github/workflows/statuslite.yml and does not commit or push. Ask the user which services to watch if it is not clear, then tell them the returned nextSteps.',
    inputSchema: {
      type: 'object',
      properties: {
        services: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Name shown on the public page.' },
              url: { type: 'string', description: 'https://…, tcp://host:port or dns://hostname. Must be reachable from the internet.' },
            },
            required: ['url'],
            additionalProperties: false,
          },
        },
        title: { type: 'string', description: 'Title of the status page.' },
        pages: { type: 'boolean', description: "Publish to GitHub Pages even if the repository may already have a site there. This REPLACES that site, so only set it when the user has agreed." },
      },
      required: ['services'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: (_, args) => setupProject({ dir, services: Array.isArray(args.services) ? args.services : [], title: args.title, pages: args.pages === true }),
  },
  {
    name: 'check_services',
    title: 'Try the checks now',
    description: 'Check every configured service once from this computer and return the results. Saves nothing. Use it after setup to catch wrong addresses.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: async () => ({ services: await checkServices(dir) }),
  },
];
