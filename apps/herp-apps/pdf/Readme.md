# PDF Documents app

Renders documents — offers, order confirmations, labels — from JSON templates to PDF, and hands the
file to the workflow that asked for it.

## How a document is produced

```
menu trigger → fetch (the record) → [ask user: preview + edit texts] → createPdf → addAsset
```

1. The workflow's **fetch** node loads the record, with the permissions of the user who triggered it.
2. **createPdf** (this app) renders the template with that data and parks the finished PDF.
3. The core's **addAsset** node fetches the file, stores it as an asset and attaches it to a field.

This app therefore never reads anyone's business data and knows nothing about offers, orders or
positions: the record arrives as a node input, and the template says what to do with it. Its
permissions are its own templates plus asset bytes (logos, position images, letterheads).

## Why html

The template is JSON, rendered to html, printed by Chromium in a Gotenberg container. Flow layout is
what business documents need: a positions table that grows past the page, a header that repeats and a
totals block that follows the table. `page`, `styles` and `blocks` say nothing about html, so a second
renderer (pdfmake for label sheets) stays possible; `css` and `className` are the deliberate
html-only escape hatch.

## The template document

```json
{
  "page": { "size": "A4", "margin": [20, 20, 25, 20], "firstPage": { "marginTop": 90 },
            "letterhead": { "first": "Content__system__assets.…", "following": "…" },
            "footer": "Page {{page}} / {{pages}}" },
  "styles": { "small": { "size": 8, "color": "#555" } },
  "blocks": [
    { "type": "address", "lines": ["{{context(record:/customer/name;)}}", "{{context(record:/customer/city;)}}"] },
    { "type": "text", "slot": "intro", "value": "Unser Angebot Nr.: {{context(record:/inquiryNumber;)}}" },
    { "type": "table", "repeat": "{{context(record:/positions;)}}",
      "columns": [
        { "label": "Position", "width": 1, "cell": [{ "text": "{{context(item:/position;)}}" }] },
        { "label": "Artikel", "width": 5, "cell": [
          { "text": "{{context(item:/title;)}}", "bold": true },
          { "text": "{{context(item:/notes;)}}", "slot": "notes" } ] }
      ] },
    { "type": "totals", "rows": [{ "label": "Gesamt", "value": "{{context(record:/grossTotal;)}}", "strong": true }] }
  ],
  "css": ".block-totals { margin-top: 6mm; }"
}
```

- **Scopes:** `record` (the fetched document), `item` (the current row of a repeat), `currentUser`,
  `tenant`.
- **Slots** mark text an editor may change in the preview. Inside a repeat the row's hid is part of
  the key (`Content__…__inquiryPosition.7.notes`), so reordering positions cannot move an edited text
  to another row.
- **Images** are inlined as data URIs — the printing browser has no herp session and cannot fetch an
  asset by url.

## Operating it

The app needs a **Gotenberg** container it can reach:

```yaml
gotenberg:
  image: gotenberg/gotenberg:8
  restart: unless-stopped
```

Then `gotenbergUrl` in the app's configuration (or `GOTENBERG_URL`); the default is
`http://gotenberg:3000`. Fonts come from that image — a corporate font has to be installed there.

## Endpoints

| Route | What it does |
|---|---|
| `POST /api/preview` | The document html with editable slots marked, for the preview widget |
| `POST /api/render` | The same pipeline, answering with the PDF |
| `POST /nodes/createPdf` | The workflow node (called by the engine) |

Both routes take `{ template, data, overrides?, currentUser?, tenant? }`. The record travels in the
body: the widget fetched it with the user's own session, so their permissions decided what is in it.
