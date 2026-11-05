---
"api": minor
---

admin: 🗂️ New special permission "Update content without recording a version" (`Special__content__skipVersion`, action update): its holder may save a record without adding a version to its history — meant for apps doing bookkeeping writes, such as a conversation's summary fields, not for edits a user should be able to trace. No role gets it on installation or by default; an app that needs it declares it in its manifest, or an administrator grants it in the role editor.
dev: 🧾 `PUT /api/content/:bundle/:entity/:id?skipVersion=true` records no version for the write; without the special permission the update is refused with 403 before anything is written. The check lives in `ContentResolver.updateContent` (`requestedSkipVersion`); the workflow Update node's "Record no version" keeps working without the permission.
