---
"api": minor
"web": minor
---
user: 📅 New view type "Calendar". It shows records in a month, week, work week, day or agenda, from a date range field or from date fields. A narrow calendar opens in the agenda. Entries take the colour of a fixed accent or of their status.
user: 🖱️ In the calendar an entry is dragged to another time or day and pulled at its edge to resize it. A click on a free slot, or a pull over more time, opens the create form in the sidebar rail with the time filled in.
user: 🌍 An entry in another time zone keeps its zone when it is moved. Its tooltip shows the time in the person's zone and in its own zone.
user: 🐛 A Cmd/Ctrl click on a calendar entry without an item action opens the record in a new tab.
dev: 📅 `viewType.calendar` (time as a block `{ range: { field } }` or `{ fields: { start, end, defaultDuration, allDay } }`, title template with pills, display, colour, background filter, editable, createAction, editForm, itemActions, modes, grid steps, visible hours). Field references are typed hids.
dev: ✍️ Optimistic writes of views live in `views/writes/` (planner and calendar), and a pending write understands dateRange values. FormSection takes `onCreated`, and the new `RecordRailCreate` creates a record in the sidebar rail of a view.
