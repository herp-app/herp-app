---
"api": minor
---

admin: 🔕 New special permission "Write content without starting workflows" (`Special__content__skipWorkflowTriggering`, actions create, update and delete). Its holder may save or delete a record without starting the workflows that listen to it. It is meant for a bulk import, such as the integrator's night sync, after which the derived values are rebuilt on purpose. No role gets it on installation. An app that needs it declares it in its manifest, or an administrator grants it in the role editor.
dev: 🔕 `POST /api/content/:bundle/:entity`, `PUT` and `DELETE /api/content/:bundle/:entity/:id` take `?skipWorkflowTriggering=true`. Without the special permission for the write's action the request is refused with 403 before anything is written. The content event then carries `skipWorkflowTriggering`, and the content triggers start no job for it. Versions, search and live updates see the write as always.
