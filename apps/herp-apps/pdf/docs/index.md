---
title: PDF Documents
---

# PDF Documents

The app renders documents like offers, order confirmations and labels from JSON templates to PDF.
A workflow asks for the document, and the app hands the finished file back to the workflow, which
stores it as an asset:

```
menu trigger → fetch (the record) → [ask user: preview + edit texts] → createPdf → addAsset
```

The app does not read business data by itself. The record comes from the workflow, with the
permissions of the user who started it. The app only reads its own templates and the images it
puts into the document (logos, position images, stationery).

## Gotenberg

The PDF is printed by Chromium in a [Gotenberg](https://gotenberg.dev) container. There are two ways
to run it.

**The sidecar (default).** herp starts Gotenberg next to the app when you install it as a managed
app. Only the app reaches it, and no port is published. You do not have to set anything. An external
app gets no sidecar (see **External app** below).

**An own Gotenberg.** Use it when you need corporate fonts, a bigger machine, or one Gotenberg for
several systems. See [Own Gotenberg](own-gotenberg.md) for how to switch.

The app writes a line to its log at start and after each settings change, for example
`pdf: renders with Gotenberg at http://pdf-herp-app-gotenberg:3000 (from the sidecar), timeout 60000 ms`.
It tells which Gotenberg the app uses now. A password is never in this line.

## Settings

You find them on the page of the app, tab **Configuration**. All of them are optional. A saved
change works for the next document, without a restart. herp tells the app about the change once.
If this call gets lost, the app reads the settings again after one minute by itself.

| Setting | What it does |
| --- | --- |
| Own Gotenberg URL | The url of an own Gotenberg. When it is set, the app uses it and not the sidecar. |
| Timeout per document (ms) | How long the app waits for one PDF. Empty means 60000 (one minute). |
| Basic auth user | For an own Gotenberg behind basic auth. |
| Basic auth password | For an own Gotenberg behind basic auth. It is a secret, only the app can read it. |

**External app.** By default herp keeps a secret setting only for an app it runs itself (a managed
app). The basic auth password is a secret, so herp refuses to install or update this app as an
external app (registered by its url, or `pnpm dev` against a local herp). To run it as an external
app anyway, the herp administrator sets `secrets.externalApps` to `true` in the server config on
purpose. The app then reads the password in plain text from herp, so the connection from the app
to herp (the herp URL the app calls) should use https or stay inside a trusted network. An external
app gets no sidecar, because herp runs nothing for it. So set **Own Gotenberg URL** (or
`gotenbergUrl` in config.json or `GOTENBERG_URL`) to a Gotenberg you run yourself.

**Timeout.** A long document with many images can take some seconds. When the app gives up, the
workflow fails with "Gotenberg did not answer within … ms". Raise the timeout then. The sidecar itself
stops a document after 120 seconds, so a higher timeout only helps with an own Gotenberg.

## Fonts

Chromium can only use the fonts that are installed in the Gotenberg image. The sidecar has the
fonts that Gotenberg ships (for example Noto, Liberation and DejaVu). Use one of them in your
templates, or run an own Gotenberg image with your corporate fonts, see
[Own Gotenberg](own-gotenberg.md).
