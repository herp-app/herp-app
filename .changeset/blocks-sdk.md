---
"herp-app": minor
"herp-app-pdf": patch
"herp-app-email": patch
---
dev: 🧩 New `app.documentType(...)`: an app declares the document types it renders with herp-blocks, and the SDK sends them with the registration. A document type is defined with `defineDocumentType` and named `<app name>/<name>`. An app with several renderers declares one for each.
dev: 🧩 `app.documentType` fails when the app starts for what the core would refuse: a name that is not of this app, a name or a hid used twice, one block name for two different blocks.
dev: 🧩 The SDK always sends the block registration, also an empty one. So the core takes back the document types an earlier version of the app registered. An older core ignores the new field.
dev: 🧩 The PDF app registers `pdf.herp.app/document` and the e-mail app `email.herp.app/template`. After the next start of the apps they are listed under `GET /api/blocks/documentTypes`.
dev: 📦 `herp-app` depends on `herp-blocks` now.
