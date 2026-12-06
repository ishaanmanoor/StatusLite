// Renders docs/*.md with the same safe markdown renderer the status page uses.
import { renderMarkdown } from './markdown.js';

const body = document.getElementById('doc');
const links = [...document.querySelectorAll('.docs nav a[data-doc]')];

async function show(name) {
  const doc = links.some((a) => a.dataset.doc === name) ? name : 'getting-started';
  links.forEach((a) => a.classList.toggle('active', a.dataset.doc === doc));
  try {
    const res = await fetch(`docs/${doc}.md`);
    if (!res.ok) throw new Error(res.status);
    let html = renderMarkdown(await res.text(), { headingOffset: 0 });
    // Rewrite links between docs (foo.md) to in-page routes.
    html = html.replace(/href="(?:\.\/)?([\w-]+)\.md(#[\w-]*)?"/g, (_, n) => `href="#${n}"`);
    body.innerHTML = html;
    document.title = `${body.querySelector('h1')?.textContent || 'Docs'} · StatusLite`;
    window.scrollTo({ top: 0 });
  } catch {
    body.innerHTML = '<h1>Not found</h1><p>That page could not be loaded. <a href="https://github.com/ishaanmanoor/StatusLite/tree/main/docs">Read the docs on GitHub</a>.</p>';
  }
}
addEventListener('hashchange', () => show(location.hash.slice(1)));
show(location.hash.slice(1));
