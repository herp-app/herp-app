---
"api": minor
"web": minor
---

admin: 🗂️ New view type "List and detail": a list of records, each drawn by a display, with the record a click opens beside it — the list stays, the divider can be dragged and its width is remembered per view. What the pane shows is the view's detail action (a menu with a display or an edit form, saved with the normal Save button), else the entity's default display. The open record is part of the address (`<view path>/<hid>`), so a copied link or a reload opens list and record again; new records of the entity appear in the list by themselves. The filter bar of every view wraps in a narrow column instead of overflowing it.
dev: 🧩 `TAB_SET_CONTENT_ID` and `useTabRecord()` set the record of a tab's current entry without navigating; `EmbeddedSection` renders a display or form section inside another page (no breadcrumb, no "Save & Back", its own header actions).
