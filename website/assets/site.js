// Nav toggle + copy buttons for the StatusLite website.
document.querySelector('.nav-toggle')?.addEventListener('click', (e) => {
  const nav = e.currentTarget.closest('.nav');
  e.currentTarget.setAttribute('aria-expanded', String(nav.classList.toggle('open')));
});
document.querySelectorAll('[data-copy]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy);
      const old = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = old), 1400);
    } catch { /* clipboard blocked */ }
  });
});
