---
"api": minor
"web": minor
---

admin: ✨ New input widget "Workflow trigger selector" for text fields of app configuration records. It is system only: the designer does not offer it, an app wires it in the configuration it ships. It offers the triggers of a workflow that have a key, and stores the key. The workflow comes from a reference field of the same form (option "Workflow reference field", default `workflow`). The option "Trigger source" picks manual (default), menu or mobile triggers.
admin: 🧭 The widget is locked until a workflow is chosen. It is not shown when the workflow has no trigger with a key and nothing is stored. A stored key the workflow no longer has stays visible, so it can be cleared.
dev: 🧩 `triggerOptionsOf(workflow, source)` in `workflowTriggerOptions.ts` reads the keys as the core does (`config.key`, trimmed). The widget type is `FieldWidgetType.6b0854b8f25980e1e2bb0c0a` (`stringWorkflowTriggerSelector`).
