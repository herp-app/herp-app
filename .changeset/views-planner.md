---
"api": minor
"web": minor
---
user: 🗓️ New view type "Planner". Cards are dragged onto days over several weeks, in an order inside each day, with a day sum per capacity against a limit (fixed or from records of another entity). Cards without a day wait in a backlog. A drop sets the day, the rank and the pin of the card in one save. The record opens in the sidebar rail like in the kanban.
user: 🐛 The sidebar rail of the kanban saves only the fields the user changed. Before, a card moved on the board could get its old column back when the rail saved.
dev: 🗓️ `viewType.planner` (dateField, rankField, pinField, groupField, cardDisplay, editForm, itemActions, capacities with a limit block `{ value }` or `{ fromEntity }`, range, backlog). Field references are typed hids (`Field__dateOnly.<hex>`), the schema refuses another field type.
dev: 🔗 A context path can follow a reference: `{{context(formValues:/entity.fields)}}` reads the fields of the chosen entity (reference cache in the data context, loaded on demand). With it a reference widget can prefilter on records of an entity in the form.
dev: 🕒 `/users/info` gives the time zone of the request tenant, so a role without read right on tenants still gets the tenant zone. herp-times has day helpers (`addDays`, `dayOfWeek`, `daysBetween`, `startOfWeek`).
dev: 🔗 A field hid (`Field__<type>.<hex>`) loads by id through `/fields/:id`, so the reference widget shows a stored field without loading its whole option list.
