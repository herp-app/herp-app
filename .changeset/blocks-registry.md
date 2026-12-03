---
"api": minor
"herp-types": minor
"herp-blocks": minor
---
dev: 🧩 An app can tell the core which document types it renders. The registration takes a new field `blocks` (`IAppBlocks` from herp-blocks): every block type the app draws once, and the document types that name them. The core keeps it on the app record, like the endpoints, and replaces it as a whole with every registration. An empty registration takes it back, the record then has no `blocks` key.
dev: 🧩 The core checks a block registration before it takes it: document types and own blocks carry the name of the app, hids have the right form, descriptors are in shape. A property kind or a key the core does not know yet is taken as it is, so an app built with a newer herp-blocks can still register.
dev: 🧩 New registry `BlockDocumentTypeService` with the records `BlockDocumentType`: the document types of the installed apps with their block descriptors. It reads the app records and needs no reload.
dev: 🧩 New REST routes `GET /api/blocks/documentTypes` and `GET /api/blocks/documentTypes/:id`, behind the new right `BlockDocumentType` `read`. No role gets this right by itself, an administrator hands it out.
dev: 🧩 herp-blocks packs and checks the registration: `appBlocksOf`, `documentTypesOf` and `appBlocksIssues`.
dev: 📦 `api` and `herp-types` depend on `herp-blocks` now. The api image builds the package too.
