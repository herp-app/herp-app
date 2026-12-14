---
"api": minor
---

admin: 🧩 Four built-in page types join the system layouts: `record_simple` (header chips, one "Details" card, a rail with actions and activity), `record_card` (title, subtitle, chips, facts, footer), `record_row` (title, meta, details) and `record_embedded` (title, a facts strip, main; for reference displays and modals). A display or form picks one like any other layout and maps its fields to the slots. The five older layouts stay.
admin: 🧩 A fifth page type `record_detail` is a record's detail page: media and chips in the page header, a key-facts strip, a wide (`main`) and a narrow column (`side`) and the rail with actions and activity. A page places its own cards into the columns.
dev: 🧩 A placement can hold other placements: a card (`element.fieldset`) placed in a slot shows every placement whose `parent` names it (`parent: { placement: <the card's _hid>, slot: content }`). One level for now; a placement whose parent is missing renders in its own slot.
admin: 🧩 Tabs can be placed like a card (`element.tabs`): one place per tab, a placement names the tabs and a tab as its `parent` (`slot: <tab id>`). With a label the tabs sit in a card frame. In the designers they come from the palette; the content of a removed tab moves to the first tab left.
