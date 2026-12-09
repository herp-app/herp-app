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

## PDF/A, embedded files and XMP

`createPdf` can write a document as PDF/A-3b (configuration `pdfa`), embed files into it (input
`attachments`) and add a caller's `rdf:Description` elements to its XMP metadata (input `xmp`). This
is how an e-invoice app gets a ZUGFeRD / Factur-X file without this app knowing invoices. It is done
with pdf-lib after the letterhead ([src/pdf/finish.ts](src/pdf/finish.ts)), not by Gotenberg, whose
PDF/A conversion runs through LibreOffice and prints the pages again. The contract is in
[docs/pdfa.md](docs/pdfa.md). `scripts/check-pdfa.sh` (Docker) renders a sample invoice and validates
it with veraPDF and Mustangproject.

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
- **QR codes**: `{ "type": "qrCode", "value": "{{context(record:/token;)}}", "size": 40 }` draws the
  text of `value` as a QR code, `size` mm wide and high (30 without one). An empty value draws
  nothing. The style of the block places it, for example `"align": "center"`.

## Operating it

The app needs **Gotenberg**. It brings it as a sidecar (`gotenberg/gotenberg:8.37.0`). herp starts it
next to the app, in the network of the app only. The app finds it by the env
`HERP_SIDECAR_GOTENBERG_HOST` and `HERP_SIDECAR_GOTENBERG_PORT` that herp sets (the container name,
for example `pdf-herp-app-gotenberg`). Its short name in the app network is `gotenberg`, and
`http://gotenberg:3000` is only the last fallback. The sidecar is optional and on by default, so a
normal (managed) install needs no setting at all.

For an own Gotenberg (corporate fonts, a bigger machine), turn the sidecar off at the install or later
on the app page, and set **Own Gotenberg URL** in the app settings. The settings also have the timeout
per document and basic auth for an own Gotenberg. A saved change works without a restart. Fonts come
from the Gotenberg image, so a corporate font has to be installed there.

The basic auth password is a secret setting. By default herp keeps secrets only for an app it runs
itself, so herp refuses this app as an external app (by url, or `pnpm dev` against a local herp).
To run it as an external app, set `secrets.externalApps` to `true` in the herp server config on
purpose. The app then reads the password in plain text from herp, so the connection from the app to
herp (the herp URL the app calls) should use https or stay inside a trusted network. An external app
gets no sidecar, because herp runs nothing for it. So set **Own Gotenberg URL** (or `gotenbergUrl` in
config.json or `GOTENBERG_URL`) to a Gotenberg you run yourself.

The app finds Gotenberg in this order: the setting `gotenbergUrl`, the sidecar
(`HERP_SIDECAR_GOTENBERG_HOST` and `_PORT`), `gotenbergUrl` in config.json or `GOTENBERG_URL` (the
old way, still read), then `http://gotenberg:3000`.

The documentation in [docs/](docs/index.md) is shown on the app page in herp, tab "Documentation".

## Endpoints

| Route | What it does |
|---|---|
| `POST /api/preview` | The document html with editable slots marked, for the preview widget |
| `POST /api/render` | The same pipeline, answering with the PDF |
| `POST /nodes/createPdf` | The workflow node (called by the engine) |

Both routes take `{ template, data, overrides?, currentUser?, tenant? }`. The record travels in the
body: the widget fetched it with the user's own session, so their permissions decided what is in it.
