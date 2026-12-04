---
"herp-blocks": minor
"herp-app-pdf": patch
"herp-app-email": patch
---
dev: 🧩 A block no longer names the targets that draw it. An app declares a document type with `defineDocumentType` and lists there the blocks its renderer draws. `TARGETS`, `Target` and `targets` are gone.
dev: 🧩 An app can list blocks of its own in its document type. They are named with the app's name, like `website.herp.app/hero`, and described with the same property kinds as the blocks of the package. The shared fragments `blockBase`, `valueFormat` and `align` are exported for that.
dev: 🧩 A property that not every renderer can read names a capability with `requires` (`stylesheet` for class names, `roundImage` for a round image). A document type lists the capabilities of its renderer.
dev: 🧩 `BlockRenderers`, `BlockFor`, `BlockOf`, `BlockNameOf`, `renderBlock` and `isBlockOf` take the document type instead of a target name. `validateBlocks` takes `documentType` instead of `target` and `registry`, and its issue code `notForTarget` is now `notInDocumentType`.
dev: 🧩 A document type is named `<app name>/<name>` and carries a hid `BlockDocumentType.<hid>`. The PDF app declares `pdf.herp.app/document`, the e-mail app `email.herp.app/template`. What they draw is unchanged. Their messages name the document type now, for example "is not read by email.herp.app/template".
