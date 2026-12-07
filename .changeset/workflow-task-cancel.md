---
"api": minor
"web": minor
"herp-types": minor
---

admin: 🗑️ Workflows have a new setting "Cancellable". When it is on, the people who get a task of a run can cancel it, for example after they started the workflow by mistake. This cancels the whole run. Records the run already created stay. The setting applies to tasks created after the change. To cancel only at one step, keep using a button that leads to an End node.
user: 🗑️ A task that may be cancelled shows "Cancel workflow" in its dialog. It asks first and then cancels the whole workflow.
dev: 🗑️ New route `POST /api/workflows/tasks/:taskId/cancel` for the assignees of a task. Tasks carry `cancellable` on the wire, copied from the workflow when the task is created. The admin's job cancel and the task cancel share `cancelJobRun`.
