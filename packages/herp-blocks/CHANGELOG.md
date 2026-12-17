# herp-blocks

## 0.2.1

### Patch Changes

- 50ed67b: 📖 Every package has a README on npm, with what it is for and an example.
- Updated dependencies [50ed67b]
  - herp-expressions@0.2.1
  - herp-times@0.1.1

## 0.2.0

### Minor Changes

- f205a3b: 📅 Dates in PDF documents and e-mails now read like on herp's screens. They follow the date format of the template's language, the translation key `dateInputFormat` (for German `dd.MM.yyyy`, so 03.12.2026). A language without that key prints `dd.MM.yyyy`, the built-in reply in English too.
  📅 A date-only value, such as an invoice date, always prints as that day. It no longer moves to the day before on a server west of Greenwich.
  📅 herp-blocks: `IFormatting` takes `datePattern` (date-fns tokens, as `formatInZone` of herp-times reads them) and `timeZone` for instants. `formatValue` takes them as a fifth argument. The format `date` uses the pattern, `dateLong` stays with the locale. A pattern with a token herp-times does not know falls back to the locale's short date. herp-blocks now depends on herp-times.
  📅 PDF and e-mail app: the document service reads `GET /translations/:language` for the template's language and hands `datePattern` to the renderer (`IRenderOptions.datePattern`, `IMailRenderOptions.datePattern`).
- 97b79a2: 🧩 A block no longer names the targets that draw it. An app declares a document type with `defineDocumentType` and lists there the blocks its renderer draws. `TARGETS`, `Target` and `targets` are gone.
  🧩 An app can list blocks of its own in its document type. They are named with the app's name, like `website.herp.app/hero`, and described with the same property kinds as the blocks of the package. The shared fragments `blockBase`, `valueFormat` and `align` are exported for that.
  🧩 A property that not every renderer can read names a capability with `requires` (`stylesheet` for class names, `roundImage` for a round image). A document type lists the capabilities of its renderer.
  🧩 `BlockRenderers`, `BlockFor`, `BlockOf`, `BlockNameOf`, `renderBlock` and `isBlockOf` take the document type instead of a target name. `validateBlocks` takes `documentType` instead of `target` and `registry`, and its issue code `notForTarget` is now `notInDocumentType`.
  🧩 A document type is named `<app name>/<name>` and carries a hid `BlockDocumentType.<hid>`. The PDF app declares `pdf.herp.app/document`, the e-mail app `email.herp.app/template`. What they draw is unchanged. Their messages name the document type now, for example "is not read by email.herp.app/template".
- f205a3b: designer: ✨ Text blocks and table cells have the new format "Price (up to 4 decimals)". It prints an amount in its currency with two to four decimals, for unit prices that carry more than cents, such as a price per 1000 pieces.
- 21a928d: 🧩 An app can tell the core which document types it renders. The registration takes a new field `blocks` (`IAppBlocks` from herp-blocks): every block type the app draws once, and the document types that name them. The core keeps it on the app record, like the endpoints, and replaces it as a whole with every registration. An empty registration takes it back, the record then has no `blocks` key.
  🧩 The core checks a block registration before it takes it: document types and own blocks carry the name of the app, hids have the right form, descriptors are in shape. A property kind or a key the core does not know yet is taken as it is, so an app built with a newer herp-blocks can still register.
  🧩 New registry `BlockDocumentTypeService` with the records `BlockDocumentType`: the document types of the installed apps with their block descriptors. It reads the app records and needs no reload.
  🧩 New REST routes `GET /api/blocks/documentTypes` and `GET /api/blocks/documentTypes/:id`, behind the new right `BlockDocumentType` `read`. No role gets this right by itself, an administrator hands it out.
  🧩 herp-blocks packs and checks the registration: `appBlocksOf`, `documentTypesOf` and `appBlocksIssues`.
  📦 `api` and `herp-types` depend on `herp-blocks` now. The api image builds the package too.

### Patch Changes

- Updated dependencies [96e148c]
- Updated dependencies [13489d2]
  - herp-expressions@0.2.0

## 0.1.0

### Minor Changes

- 3c40dcf: 🧾 A PDF template can draw a QR code, for example the code of a ticket or a link.
  🧩 New block type `qrCode` for PDF templates: `{ "type": "qrCode", "value": "{{context(record:/token;)}}", "size": 40 }`. `value` is the text the code holds, `size` the edge length in mm (30 without one). An empty value draws nothing. Mail templates cannot draw it yet.

## 0.0.2

### Patch Changes

- Updated dependencies [58b3e4b]
  - herp-expressions@0.1.0
