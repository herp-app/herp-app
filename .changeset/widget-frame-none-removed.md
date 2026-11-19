---
"api": minor
"web": minor
---

admin: 🗑️ The widget frame "None" is gone. Composite inputs have no visible frame any more, so "None" looked the same as "Fieldset". App widget types and their instances offer only "Card" and "Fieldset", and the backwards-reference list has no frame option at all; use "Hide label" for a list without a label. A backwards-reference list that still has `frame: none` loads, the key is ignored. An app widget type or instance with `frame: none` is refused; remove the line.
dev: 🗑️ `WidgetFrame` and the web's `FieldFrameMode` are `card | fieldset`. `FieldFrame` draws a card or the fieldset (any other mode gets the fieldset) and takes a `variant` for the fieldset. The document widget with `disableCard` now sits in a group fieldset with a heading instead of a bare box.
