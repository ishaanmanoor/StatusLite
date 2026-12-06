// Static site generator: template/ + status JSON -> dist/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeHtml } from './markdown.js';
import { publicFiles } from './outputs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function writeFiles(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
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

export function renderIndex(cfg, status, { dataUrl = '', askEndpoint = '', mcpEndpoint = '' } = {}) {
  const tpl = fs.readFileSync(path.join(ROOT, 'template', 'index.html'), 'utf8');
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
  const accent = /^#[0-9a-f]{3,8}$/i.test(cfg.site.accent) ? cfg.site.accent : '#3ddc97';
  return tpl
    .replaceAll('{{TITLE}}', escapeHtml(cfg.site.title))
    .replaceAll('{{DESCRIPTION}}', escapeHtml(cfg.site.description))
    .replaceAll('{{THEME}}', escapeHtml(cfg.site.theme))
    .replaceAll('{{ACCENT}}', accent)
    .replaceAll('{{FAVICON}}', escapeHtml(cfg.site.favicon || 'favicon.svg'))
    .replace('{{BOOT}}', () => embed(boot));
}

/**
 * Build the status page into `out`. With `showcase`, the project website goes
 * to the root and the live status page to /demo (used by the StatusLite repo
 * itself; forks get just their status page at the root).
 */
export function buildSite(cfg, status, { out = 'dist', showcase = false, dataUrl = '', askEndpoint = '', mcpEndpoint = '' } = {}) {
  fs.rmSync(out, { recursive: true, force: true });
  const pageDir = showcase ? path.join(out, 'demo') : out;
  fs.mkdirSync(pageDir, { recursive: true });

  fs.writeFileSync(path.join(pageDir, 'index.html'), renderIndex(cfg, status, { dataUrl, askEndpoint, mcpEndpoint }));
  for (const f of ['app.js', 'style.css', 'favicon.svg']) {
    fs.copyFileSync(path.join(ROOT, 'template', f), path.join(pageDir, f));
  }
  writeFiles(pageDir, publicFiles(status, cfg.site.url));

  if (showcase) {
    copyDir(path.join(ROOT, 'website'), out);
    copyDir(path.join(ROOT, 'docs'), path.join(out, 'docs'));
    fs.copyFileSync(path.join(ROOT, 'src', 'markdown.js'), path.join(out, 'assets', 'markdown.js'));
    fs.copyFileSync(path.join(ROOT, 'template', 'favicon.svg'), path.join(out, 'favicon.svg'));
  }
  if (cfg.site.cname) fs.writeFileSync(path.join(out, 'CNAME'), cfg.site.cname.trim());
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  return { out, pageDir };
}
