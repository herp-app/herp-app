# herp-app-pdf

## 0.5.0

### Minor Changes

- 3c40dcf: 🧾 A PDF template can draw a QR code, for example the code of a ticket or a link.
  🧩 New block type `qrCode` for PDF templates: `{ "type": "qrCode", "value": "{{context(record:/token;)}}", "size": 40 }`. `value` is the text the code holds, `size` the edge length in mm (30 without one). An empty value draws nothing. Mail templates cannot draw it yet.

### Patch Changes

- df804ee: 🧾 A PDF template on A6 or another small ISO paper is printed on that paper. Before, it came out on US Letter.
  🐛 Chromium only knows a few paper names in `@page { size }` (A3 to A5, B4, B5, Letter, Legal, Ledger). Any other name made the rule invalid and Gotenberg printed on its default paper without a word. `page.size` of a template now takes every ISO paper of the A and B series ("A6", "B6", also "A6 landscape"): the ones Chromium does not know are written as their size in mm.
- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [ced843b]
- Updated dependencies [3c40dcf]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0
  - herp-connect@1.2.3
  - herp-blocks@0.1.0
  - herp-app@1.3.3
  - herp-widget@1.1.1

## 0.4.0

### Minor Changes

- 40ec775: 🎨 The document preview is built on herp-ui and looks like the rest of herp.
  🎨 The widget imports herp-ui instead of MUI and styles its own parts with a CSS Module (herp-widget 1.4.0); MUI and Emotion are gone from the app's dependencies. A spec keeps MUI and Emotion out of the widget sources.

### Patch Changes

- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [cd35744]
- Updated dependencies [6759d10]
  - herp-types@0.2.0
  - herp-widget@1.1.0
  - herp-app@1.3.2
  - herp-connect@1.2.2

## 0.3.1

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1
  - herp-app@1.3.1
  - herp-connect@1.2.1
  - herp-widget@1.0.3

## 0.3.0

### Minor Changes

- 13c4cf0: 🧩 Gotenberg comes with the app: herp starts it as a sidecar (`gotenberg/gotenberg:8.37.0`) next to the app, in the network of the app only, with no published port. It is optional and on by default, so a normal install needs no extra container and no setting. The update review shows it, and the update starts it.
  ⚙️ New settings on the Configuration tab of the app: an own Gotenberg URL, the timeout per document, and a user and password for an own Gotenberg behind basic auth. The password is a secret, only the app reads it. A saved change works for the next document, without a restart. If herp cannot tell the app about the change, the app reads the settings again after one minute by itself.
  🔀 To use an own Gotenberg (for example with corporate fonts), set its URL in the settings and turn the sidecar off with "Choose sidecars" on the app page.
  ⚠️ When you used an own Gotenberg before through `gotenbergUrl` in config.json or `GOTENBERG_URL`: after the update the sidecar wins over these. Put the URL into the setting "Own Gotenberg URL" (or turn the sidecar off), else your documents are printed by the sidecar with its default fonts. A `gotenberg` container you only ran for this app (the old compose snippet) is not needed any more.
  ⏱️ The sidecar allows a document up to 120 seconds. The app still waits 60 seconds unless you set another timeout.
  📖 The app page has a "Documentation" tab: what the app does, sidecar or own Gotenberg, fonts, basic auth and timeout.
  🛡️ Needs the herp release with sidecars and app settings with secrets.
  ⚠️ The basic auth password is a secret setting. By default herp keeps secret settings only for an app it runs itself (a managed app). So from this version on, herp refuses to install or update the app as an external app (registered by its url, or `pnpm dev` against a local herp). Install it as a managed app. Or, to run it as an external app, set `secrets.externalApps` to `true` in the herp server config on purpose. The app then reads the password in plain text from herp, so the connection from the app to herp (the herp URL the app calls) should use https or stay inside a trusted network. An external app gets no sidecar, because herp runs nothing for it. So set "Own Gotenberg URL" in the settings (or `gotenbergUrl` in config.json or `GOTENBERG_URL`) to a Gotenberg you run yourself.
  🧰 The app finds Gotenberg in this order: the setting, the sidecar (`HERP_SIDECAR_GOTENBERG_HOST` and `_PORT`), config.json or `GOTENBERG_URL`, then `http://gotenberg:3000`. The renderer resolves the options for every document.
  🔔 The app reads its settings with `app.settings()` at start and again on `app.onSettingsChanged`. A render also reads them again when they are older than one minute, because herp sends the change call only once. An older read that answers late never wins over a newer one, also when the newer one failed.
  🔒 User info in a Gotenberg URL becomes basic auth, and no error or log line carries a password.

### Patch Changes

- Updated dependencies [61e0081]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [66a8734]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [5cee604]
- Updated dependencies [3cbb3ea]
- Updated dependencies [3cbb3ea]
  - herp-types@0.1.0
  - herp-app@1.3.0
  - herp-connect@1.2.0
  - herp-widget@1.0.2

## 0.2.1

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 0.2.0

### Minor Changes

- 3932320: 🧱 Templates use herp's shared block model: the preview names what is wrong with a template — an unknown block, a missing spacer height, a style the template does not define — above the document, and the PDF still renders.
  🎨 A style token's `background` fills its block, and a spacer takes its style and CSS class like every other block.
  🏢 A tenant without a template of its own uses the default tenant's, with its letterhead and images, also when the workflow does not pass a tenant.
  🧱 Block types, bindings and formats come from the herp-blocks package; the renderer is a map typed by the registry's pdf target.

### Patch Changes

- Updated dependencies [3932320]
- Updated dependencies [1eb8903]
- Updated dependencies [eebd112]
- Updated dependencies [eebd112]
- Updated dependencies [3932320]
- Updated dependencies [6d05389]
  - herp-app@1.1.0
  - herp-connect@1.1.0
  - herp-blocks@0.0.2
  - herp-types@0.0.2
  - herp-widget@1.0.1

## 0.1.6

### Patch Changes

- Updated dependencies [ab5e080]
  - herp-connect@1.0.1
  - herp-app@1.0.3
