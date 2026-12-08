# Status page templates

StatusLite includes twelve complete page templates. Select one in `statuslite.config.json`:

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
| `default` | Geist type on white, a status banner with 90-day uptime, open incidents and median response time, rounded cards with 90-day bars, an incident timeline and a filterable history table. Used when you set nothing. |
| `classic` | A plain page with a solid status banner and system fonts. |
| `hosted` | The familiar hosted status page: coloured banner, 90-day bars per component and a day-by-day incident log. |
| `minimal` | One quiet column with dotted leaders and a combined 90-day strip. Follows the visitor's light or dark setting. |
| `terminal` | Command-line output with block-character history. |
| `dashboard` | Dark cards with response-time sparklines and summary numbers. |
| `heatmap` | Daily squares per service, like a contribution graph. Follows the visitor's light or dark setting. |
| `brutalist` | Heavy borders, giant type and blocky history. |
| `playful` | Rounded cards, friendly copy and chat-bubble updates. |
| `retro95` | Desktop windows, list views and a taskbar. |
| `receipt` | A printed till receipt with a barcode. |
| `departures` | A split-flap airport board with a live clock. |

`default` and `classic` have a light and dark mode: `site.theme` picks the starting mode (`light` by default, or `dark` or `auto` to follow the visitor's system), and visitors can switch with the moon button. The other templates have one fixed look (`minimal` and `heatmap` follow the visitor's system setting). `default`, `classic` and `hosted` use `site.accent` for their link colour.

The templates from `hosted` on draw the whole page from one object built by `templates/statusview.js`, which documents its fields. To change one, eject it and edit the `renderTemplate` function at the bottom of its `index.html`.

Hovering (or tapping) any daily bar shows that day's status, uptime, average response time and failed or slow checks. In the newer templates any element with a `data-tip` attribute gets this tooltip; restyle it with the `--sl-tip-bg`, `--sl-tip-ink`, `--sl-tip-border`, `--sl-tip-radius`, `--sl-tip-font` and `--sl-tip-shadow` CSS variables.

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

The default template loads the Geist and Geist Mono fonts from Google Fonts. To use system fonts instead, eject it and delete the three `fonts.googleapis.com` / `fonts.gstatic.com` lines from `index.html`; the CSS falls back to the system font stack.

Its colours are CSS variables at the top of `style.css` (`--ink`, `--ok`, `--warn`, `--down`, `--maint`, `--line`, `--soft`), with a matching set under `[data-mode='dark']`. Override any of them from `site.css` without ejecting:

```css
:root { --ink: #111827; --ok: #059669; --radius: 10px; }
```

The default template uses a few extra elements from `app.js`: `#stat-uptime`, `#stat-active` and `#stat-latency` for the numbers under the banner, `#active` with `data-layout="timeline"` for incident cards with a timeline, and `#history-rows` with `data-history-filter` buttons for the history table. Any template can use them.
