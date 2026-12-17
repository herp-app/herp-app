# herp-app-email

## 0.7.2

### Patch Changes

- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-app@1.4.2
  - herp-blocks@0.2.1
  - herp-connect@1.3.2
  - herp-widget@2.0.1

## 0.7.1

### Patch Changes

- 👁️ A form whose record has a page shows a "View" button before "Save" and "Save & back". It opens the page without saving. The menus that open a record page are named "View" now, they were named "Show".
- Updated dependencies [ebe0118]
  - herp-connect@1.3.1
  - herp-app@1.4.1

## 0.7.0

### Minor Changes

- f205a3b: 📅 Dates in PDF documents and e-mails now read like on herp's screens. They follow the date format of the template's language, the translation key `dateInputFormat` (for German `dd.MM.yyyy`, so 03.12.2026). A language without that key prints `dd.MM.yyyy`, the built-in reply in English too.
  📅 A date-only value, such as an invoice date, always prints as that day. It no longer moves to the day before on a server west of Greenwich.
  📅 herp-blocks: `IFormatting` takes `datePattern` (date-fns tokens, as `formatInZone` of herp-times reads them) and `timeZone` for instants. `formatValue` takes them as a fifth argument. The format `date` uses the pattern, `dateLong` stays with the locale. A pattern with a token herp-times does not know falls back to the locale's short date. herp-blocks now depends on herp-times.
  📅 PDF and e-mail app: the document service reads `GET /translations/:language` for the template's language and hands `datePattern` to the renderer (`IRenderOptions.datePattern`, `IMailRenderOptions.datePattern`).

### Patch Changes

- 97b79a2: 🧩 A block no longer names the targets that draw it. An app declares a document type with `defineDocumentType` and lists there the blocks its renderer draws. `TARGETS`, `Target` and `targets` are gone.
  🧩 An app can list blocks of its own in its document type. They are named with the app's name, like `website.herp.app/hero`, and described with the same property kinds as the blocks of the package. The shared fragments `blockBase`, `valueFormat` and `align` are exported for that.
  🧩 A property that not every renderer can read names a capability with `requires` (`stylesheet` for class names, `roundImage` for a round image). A document type lists the capabilities of its renderer.
  🧩 `BlockRenderers`, `BlockFor`, `BlockOf`, `BlockNameOf`, `renderBlock` and `isBlockOf` take the document type instead of a target name. `validateBlocks` takes `documentType` instead of `target` and `registry`, and its issue code `notForTarget` is now `notInDocumentType`.
  🧩 A document type is named `<app name>/<name>` and carries a hid `BlockDocumentType.<hid>`. The PDF app declares `pdf.herp.app/document`, the e-mail app `email.herp.app/template`. What they draw is unchanged. Their messages name the document type now, for example "is not read by email.herp.app/template".
- 1a6e4a2: 🧩 New `app.documentType(...)`: an app declares the document types it renders with herp-blocks, and the SDK sends them with the registration. A document type is defined with `defineDocumentType` and named `<app name>/<name>`. An app with several renderers declares one for each.
  🧩 `app.documentType` fails when the app starts for what the core would refuse: a name that is not of this app, a name or a hid used twice, one block name for two different blocks.
  🧩 The SDK always sends the block registration, also an empty one. So the core takes back the document types an earlier version of the app registered. An older core ignores the new field.
  🧩 The PDF app registers `pdf.herp.app/document` and the e-mail app `email.herp.app/template`. After the next start of the apps they are listed under `GET /api/blocks/documentTypes`.
  📦 `herp-app` depends on `herp-blocks` now.
- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [f205a3b]
- Updated dependencies [97b79a2]
- Updated dependencies [f205a3b]
- Updated dependencies [21a928d]
- Updated dependencies [1a6e4a2]
- Updated dependencies [f57bceb]
- Updated dependencies [716faa0]
- Updated dependencies [b9940c2]
- Updated dependencies [96e148c]
- Updated dependencies [a681616]
- Updated dependencies [13489d2]
- Updated dependencies [3e52184]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-app@1.4.0
  - herp-widget@2.0.0
  - herp-blocks@0.2.0
  - herp-connect@1.3.0

## 0.6.1

### Patch Changes

- b603bf0: 🎨 The page of a conversation is built like the other record pages. Its assignment is a chip under the subject, the key facts stand in one strip and the mails follow below.
  🎨 The layout `mailThreadLayout` keeps its hid and gets a `headerMeta` page area, a strip for the key facts and a region for the mails. The display `mailThreadDisplay` maps its placements to the new slots, puts labels left and hides empty fields. New field widget `threadAssignmentChip` for the chip under the subject. The chip has a colour only when the field `threadAssignment` gives its items one.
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

## 0.6.0

### Minor Changes

- c718593: 🎨 The mail widgets (preview, body, html body, attachments) are built on herp-ui and look like the rest of herp.
  🎨 The widgets import herp-ui instead of MUI and style their own parts with CSS Modules (herp-widget 1.4.0); MUI and Emotion are gone from the app's dependencies. A spec keeps MUI and Emotion out of the widget sources.

### Patch Changes

- 8c139d1: 🎨 The badges of the mail displays use herp-ui colours: `primary` instead of `blue` and `amber` instead of `orange`. They look the same as before.
- 8a373dc: 🎨 A conversation shows its facts (dates, mails, assignment, linked records, category, assignees) in a card of three columns above its mails.
- 75a2814: 🧹 The displays of the app no longer carry the removed field design (`defaultFieldDesign`). They look the same.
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

## 0.5.4

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1
  - herp-app@1.3.1
  - herp-connect@1.2.1
  - herp-widget@1.0.3

## 0.5.3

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

## 0.5.2

### Patch Changes

- 8a92217: 🖼️ The background picture of a mail frame shows once in the top left corner again, instead of repeating over the whole mail. In dark mode the dark picture now replaces the light one, instead of lying below it.

## 0.5.1

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 0.4.1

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
