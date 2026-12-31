# Status page templates

StatusLite includes eight complete page templates. Select one in `statuslite.config.json`:

```json
{
  "site": { "title": "Acme Status", "template": "dashboard" },
  "monitors": [
    { "name": "Website", "url": "https://acme.com" }
  ]
}
```

| Template | What it looks like |
|---|---|
| `default` | The top of the page takes the colour of the current state. Below it, one line per service with daily bars and response times, then a filterable history table. Used when you set nothing. |
| `classic` | A plain page with a solid status banner and system fonts. |
| `hosted` | The familiar hosted status page, with a coloured banner and a daily incident log. |
| `minimal` | One narrow column with a combined history strip. Follows the visitor's light or dark setting. |
| `dashboard` | For a screen on the office wall. Tiles stay dark while things work, then the broken one fills with colour and moves to the front. |
| `heatmap` | A month calendar coloured by the worst thing that happened each day. Pick a service to see only its days. |
| `table` | A sortable, searchable table for people with a lot of services. |
| `journal` | The history written out as dated entries, with quiet stretches summed up in a line. |

The `terminal`, `brutalist`, `playful`, `retro95`, `receipt` and `departures` designs were removed. A config that still names one is built with `default`.

`default` and `classic` have a light and dark mode: `site.theme` picks the starting mode (`light` by default, or `dark` or `auto` to follow the visitor's system), and visitors can switch with the moon button. The other templates have one fixed look (`minimal`, `heatmap` and `journal` follow the visitor's system setting). `default`, `classic` and `hosted` use `site.accent` for their link colour.

The templates from `hosted` on draw the whole page from one object built by `templates/statusview.js`, which documents its fields. To change one, eject it and edit the `renderTemplate` function at the bottom of its `index.html`.

Daily bars go back to your first check, up to 90 days (30 on small screens). Hovering (or tapping) one shows that day's status, uptime, average response time and failed or slow checks. In the newer templates any element with a `data-tip` attribute gets this tooltip; restyle it with the `--sl-tip-bg`, `--sl-tip-ink`, `--sl-tip-border`, `--sl-tip-radius`, `--sl-tip-font` and `--sl-tip-shadow` CSS variables.

## Preview and list templates

The [template gallery](templates.html) shows each built-in template with a live preview. In a project directory, run:

```sh
statuslite templates
```

## Eject a template

Copy a template into your project to edit its HTML, CSS and JavaScript. With no name, `eject` uses the template selected in your config (or `default`):

```sh
statuslite eject
statuslite eject dashboard --out status-page
```

The destination must not already exist. Then point your config at the copied folder:

```json
{ "site": { "template": "status-page" } }
```

The copied folder contains `index.html`, `style.css`, `app.js`, `statusview.js` and `favicon.svg`. Any missing optional files continue to use the shared built-in assets. The shared app script fills elements by their `id`; its supported element IDs are listed at the top of `app.js`. It dispatches a `statuslite:render` event after each data update so your script can add widgets:

```js
document.addEventListener('statuslite:render', (event) => {
  // event.detail is the full status document (the same shape as status.json)
  console.log('Overall:', event.detail.overall, 'services:', event.detail.monitors.length);
});
```

## Add CSS or head markup

For small changes that do not need a full custom template, use `site.css` and `site.head`:

```json
{
  "site": {
    "template": "minimal",
    "css": "status-page.css",
    "head": "<link rel=\"preconnect\" href=\"https://fonts.example\">"
  }
}
```

`site.css` is copied into the generated site as `custom.css`. `site.head` is inserted into the page head as HTML, so only add markup you trust. Use `site.accent` for a custom hex colour; leave it empty to keep each template's own palette.

## Custom template folders

Set `site.template` to a folder containing your `index.html`. The folder can also contain `style.css`, `app.js`, `favicon.svg` and any other static assets referenced by the page. The builder supplies missing shared assets. Keep the `{{TITLE}}`, `{{DESCRIPTION}}`, `{{THEME}}`, `{{ACCENT}}`, `{{FAVICON}}`, `{{HEAD}}` and `{{BOOT}}` placeholders where the page needs generated values. `{{BOOT}}` contains the initial status snapshot and site settings.

The default app script looks for the IDs documented in `templates/app.js`. Templates can omit sections: the app skips IDs not present in the HTML. For a fully custom page, include the shared `app.js` or write your own JavaScript and listen for the `statuslite:render` event.

## Change the default design

The default template loads Inter from Google Fonts and Satoshi from Fontshare. To use system fonts instead, eject it and delete the `fonts.gstatic.com`, `fonts.googleapis.com` and `api.fontshare.com` lines from `index.html`; the CSS falls back to the system font stack.

Its colours are CSS variables at the top of `style.css` (`--ink`, `--ok`, `--warn`, `--down`, `--maint`, `--line`, `--soft`, and `--band-ok`, `--band-warn`, `--band-down`, `--band-maint` for the top of the page), with a matching set under `[data-mode='dark']`. Override any of them from `site.css` without ejecting:

```css
:root { --ink: #111827; --ok: #059669; --radius: 10px; }
```

The default template uses a few extra elements from `app.js`: `#stat-uptime`, `#stat-active` and `#stat-latency` for the numbers under the banner, `#active` with `data-layout="timeline"` for incident cards with a timeline, and `#history-rows` with `data-history-filter` buttons for the history table. Any template can use them.
