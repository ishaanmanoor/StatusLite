// Static site generator: a template (templates/<name>/ or your own folder) + status JSON -> dist/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeHtml } from './markdown.js';
import { publicFiles } from './outputs.js';
import { BUILTIN_TEMPLATES } from './config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TEMPLATES_DIR = path.join(ROOT, 'templates');
export { BUILTIN_TEMPLATES };

/**
 * Where a template lives: a built-in name ("default", "minimal", ...) or a
 * folder with an index.html, relative to the working directory.
 */
export function resolveTemplate(name = 'default', cwd = process.cwd()) {
  if (!name || BUILTIN_TEMPLATES.includes(name)) {
    return { name: name || 'default', dir: path.join(TEMPLATES_DIR, name || 'default'), builtin: true };
  }
  const dir = path.resolve(cwd, name);
  if (!fs.existsSync(path.join(dir, 'index.html'))) {
    throw new Error(`site.template: "${name}" is not a built-in template (${BUILTIN_TEMPLATES.join(', ')}) and has no index.html`);
  }
  return { name, dir, builtin: false };
}

/** Copy a template's files (everything except index.html) over the shared defaults. */
function copyTemplateAssets(template, dest) {
  fs.copyFileSync(path.join(TEMPLATES_DIR, 'app.js'), path.join(dest, 'app.js'));
  fs.copyFileSync(path.join(TEMPLATES_DIR, 'statusview.js'), path.join(dest, 'statusview.js'));
  fs.copyFileSync(path.join(TEMPLATES_DIR, 'favicon.svg'), path.join(dest, 'favicon.svg'));
  fs.copyFileSync(path.join(TEMPLATES_DIR, 'default', 'style.css'), path.join(dest, 'style.css'));
  copyDir(template.dir, dest, (name) => name !== 'index.html' && name !== 'README.md' && !name.startsWith('.'));
}

function customHead(cfg) {
  let head = '';
  if (cfg.site.css) head += '<link rel="stylesheet" href="custom.css" />';
  if (cfg.site.head) head += `\n${cfg.site.head}`;
  return head;
}

export function writeFiles(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

function copyDir(src, dest, keep = () => true) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (!keep(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function projectNavigation(siteUrl) {
  const items = JSON.parse(fs.readFileSync(path.join(ROOT, 'website', 'assets', 'navigation.json'), 'utf8'));
  const demoUrl = siteUrl || 'https://ishaanmanoor.github.io/StatusLite/demo/';
  const websiteRoot = new URL('../', demoUrl);
  return items.map((item) => ({ label: item.label, url: new URL(item.href, websiteRoot).href }));
}

export function resolveDataUrl(cfg, env = process.env) {
  const v = cfg.site.dataUrl;
  if (v && v !== 'auto') return v === 'none' ? '' : v;
  if (env.GITHUB_REPOSITORY && env.GITHUB_ACTIONS) {
    return `https://raw.githubusercontent.com/${env.GITHUB_REPOSITORY}/status-data/status.json`;
  }
  return '';
}

/** JSON safe to embed inside <script type="application/json">. */
const embed = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

export function renderIndex(cfg, status, { dataUrl = '', askEndpoint = '', mcpEndpoint = '', template } = {}) {
  const tpl = fs.readFileSync(path.join((template || resolveTemplate(cfg.site.template)).dir, 'index.html'), 'utf8');
  const boot = {
    site: {
      title: cfg.site.title,
      description: cfg.site.description,
      logo: cfg.site.logo,
      links: cfg.site.links,
      footer: cfg.site.footer,
      refreshSeconds: cfg.site.refreshSeconds,
    },
    dataUrl,
    askEndpoint,
    mcpEndpoint,
    repo: process.env.GITHUB_REPOSITORY || '',
    snapshot: status,
  };
  // 'initial' makes var(--accent-user, <template default>) fall back to the template's own colour.
  const accent = /^#[0-9a-f]{3,8}$/i.test(cfg.site.accent) ? cfg.site.accent : 'initial';
  const head = customHead(cfg);
  const page = tpl.includes('{{HEAD}}') ? tpl : tpl.replace('</head>', '{{HEAD}}\n</head>');
  return page
    .replaceAll('{{TITLE}}', escapeHtml(cfg.site.title))
    .replaceAll('{{URL}}', escapeHtml(cfg.site.url))
    .replaceAll('{{DESCRIPTION}}', escapeHtml(cfg.site.description))
    .replaceAll('{{THEME}}', escapeHtml(cfg.site.theme))
    .replaceAll('{{ACCENT}}', accent)
    .replaceAll('{{FAVICON}}', escapeHtml(cfg.site.favicon || 'favicon.svg'))
    .replace('{{HEAD}}', () => head)
    .replace('{{BOOT}}', () => embed(boot));
}

/**
 * Build the status page into `out`. With `showcase`, the project website goes
 * to the root and the live status page to /demo (used by the StatusLite repo
 * itself; forks get just their status page at the root).
 */
function writePage(cfg, status, dir, opts) {
  const template = resolveTemplate(cfg.site.template);
  fs.mkdirSync(dir, { recursive: true });
  copyTemplateAssets(template, dir);
  if (cfg.site.css) fs.copyFileSync(path.resolve(cfg.site.css), path.join(dir, 'custom.css'));
  fs.writeFileSync(path.join(dir, 'index.html'), renderIndex(cfg, status, { ...opts, template }));
  writeFiles(dir, publicFiles(status, cfg.site.url));
}

export function buildSite(cfg, status, { out = 'dist', showcase = false, dataUrl = '', askEndpoint = '', mcpEndpoint = '' } = {}) {
  fs.rmSync(out, { recursive: true, force: true });
  const pageCfg = showcase ? { ...cfg, site: { ...cfg.site, links: projectNavigation(cfg.site.url) } } : cfg;
  const pageDir = showcase ? path.join(out, 'demo') : out;
  writePage(pageCfg, status, pageDir, { dataUrl, askEndpoint, mcpEndpoint });

  if (showcase) {
    copyDir(path.join(ROOT, 'website'), out);
    copyDir(path.join(ROOT, 'docs'), path.join(out, 'docs'));
    fs.copyFileSync(path.join(ROOT, 'src', 'markdown.js'), path.join(out, 'assets', 'markdown.js'));
    fs.copyFileSync(path.join(TEMPLATES_DIR, 'favicon.svg'), path.join(out, 'favicon.svg'));
    // A live preview of every built-in template, for the website's template gallery.
    for (const name of BUILTIN_TEMPLATES) {
      const previewCfg = { ...pageCfg, site: { ...pageCfg.site, template: name, css: '', head: '' } };
      writePage(previewCfg, status, path.join(out, 'preview', name), { dataUrl });
    }
  }
  if (cfg.site.cname) fs.writeFileSync(path.join(out, 'CNAME'), cfg.site.cname.trim());
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  return { out, pageDir };
}
