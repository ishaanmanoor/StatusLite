# Status page templates

StatusLite includes four complete page templates. Select one in `statuslite.config.json`:

```json
{
  "site": { "title": "Acme Status", "template": "minimal" },
  "monitors": [
    { "name": "Website", "url": "https://acme.com" }
  ]
}
```

Available built-in templates are `default`, `minimal`, `compact` and `terminal`. The default page has a status banner and service history; minimal uses a single serif column without charts; compact puts service history in a dense table; terminal uses a dark, monospace layout.

## Preview and list templates

The [template gallery](templates.html) shows each built-in template with a live preview. In a project directory, run:

```sh
statuslite templates
```

## Eject a template

Copy a template into your project to edit its HTML, CSS and JavaScript. With no name, `eject` uses the template selected in your config (or `default`):

```sh
statuslite eject
statuslite eject compact --out status-page
```

The destination must not already exist. Then point your config at the copied folder:

```json
{ "site": { "template": "status-page" } }
```

The copied folder contains `index.html`, `style.css`, `app.js` and `favicon.svg`. Any missing optional files continue to use the shared built-in assets. The shared app script fills elements by their `id`; its supported element IDs are listed at the top of `app.js`. It dispatches a `statuslite:render` event after each data update so your script can add widgets:

```js
document.addEventListener('statuslite:render', (event) => {
  console.log('Latest status:', event.detail.status);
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
