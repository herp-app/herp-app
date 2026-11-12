---
"api": minor
"web": minor
---

admin: 🎨 A vocabulary term can have a color: set it next to the label under Administration › Vocabularies (a hex color, primary, secondary or a MUI color like red). Setting it needs the same right as renaming a term. Terms without a color stay as they are.
admin: 🏷️ New display widget "Tags" for a list of vocabulary values: the terms show as chips in one row, each in its term's color. The standard vocabulary display still shows plain text.
dev: 🎨 Vocabulary terms carry an optional `color` (`IVocabularyTerm` in herp-types); `PATCH /vocabularies/:vocabulary/terms/:key` takes `color` (null removes it). A string field can now set `options.format: color`, which refuses on every write anything `isColorValue` (herp-types/utils) does not accept; the term color uses it. The web resolves a color with `resolveColorToHex` and `contrastText` from `utils/colorValue`, now also used by layout badges, and both only let known color values into a style.
