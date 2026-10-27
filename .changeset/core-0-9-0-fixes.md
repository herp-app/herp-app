---
"api": minor
"web": minor
---
user: 🧾 Lists whose filter uses a context value such as the signed-in user (e.g. "My inquiries") wait for that value instead of failing right after a restart. If a value is not available on a page, the list says so instead of showing unfiltered entries. The signed-in user also stays known for the whole session; before, the app could lose it right at start-up until the next reload.
user: ✏️ Form defaults fill only an empty field: an explicitly empty value stays empty, `false` and `0` are real defaults, and a checkbox is only pre-ticked by a `true` default.
user: 👥 The same user on two devices in one live form: the typed text reaches the other device, a disconnect no longer cuts off the user's other device, and a second device joining no longer resets the first.
user: 🌐 Error messages from the server are translated in the workflow menu button's tooltip, the same as in the message bar.
user: 🔄 An open display, and a form opened afterwards, shows a change to its record right away again, e.g. a photo a workflow stored. Before, it appeared only after reloading the page.
admin: ⚠️ A filter with an empty list (`$in: []`) now matches nothing, on ids and on every other field, in database queries and in configuration lists. Before, it matched everything.
admin: 🧱 A taken unique value answers 409 and names the field, instead of 500. Updating or deleting a missing record answers 404, like reading one.
admin: 🔗 A list reference whose target was deleted no longer hangs the read: the target populates as empty, and the stored reference stays.
admin: 📑 Paging over equal sort values is stable: every sort breaks ties by id.
admin: 🔎 A content write that skips its version is still indexed for search.
admin: 🧩 A field's default input and display widget must be a real FieldWidget id. A value like `FieldWidget_<hex>` used to pass the check.
admin: 🏷️ A record's label falls back to the entity's default-label rule when the entity has no `defaultLabel`.
dev: 🧹 All hid handling lives in herp-types' `hid/` module (pattern, type, hex, content type build and parse, `getHid`). api and web use it instead of local regexes and `split('__')` copies, and web hids are stringified with `getHid`. randomUuid has a fallback when `crypto` is missing. Source folders named `configuration` under apps/api/src are no longer git-ignored.
