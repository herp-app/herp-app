---
"web": minor
"api": patch
---

admin: 🧷 The actions of a display now also show on every timeline entry the display draws, and act on that entry's own record — e.g. "Reply" on a mail in a customer's timeline starts the reply for that mail, not for the customer. A workflow action receives the entry's record as `contentId`, and a create form's prefill (`{{contentId}}`, `contentValues`) is taken from the entry too. Up to two actions sit as small buttons in the entry's header, more behind a "⋮" menu; workflow actions the user may not run are left out, so the "⋮" menu only appears when it holds something. The description of the display's "Actions" field says so.
dev: 🧩 `useResolvedMenus(actions)` (`components/menus/useResolvedMenus.ts`) turns a config's menu references — populated menus or hids — into the menus to render; the timeline's own actions and its entries' actions both use it. `useVisibleMenus(menus, recordHid)` (`components/menus/useVisibleMenus.ts`) leaves out workflow arms whose trigger metadata is refused (403), for placements that lay entries out by count; `workflowTriggerInfoPath` and `isForbiddenError` are exported from `useWorkflowMenuTrigger`.
