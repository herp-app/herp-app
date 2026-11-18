---
"api": minor
"web": minor
---

user: 🎨 A colour now looks the same everywhere. Chips, tags, dots, swatches and persona colours all show the herp-ui colours. Vocabulary tags are herp-ui chips now, like the tags of a choice field.
admin: 🎨 The colour picker offers the ten herp-ui colours (Blue, Purple, Indigo, Teal, Green, Orange, Red, Pink, Brown, Grey) and a free hex. The 21 MUI colours are gone from it. The items of a choice field use the same picker now, so an item can have a hex colour too.
admin: ✅ Every stored colour is checked. Allowed are a herp-ui colour, one of `info`, `success`, `warning`, `error`, or a hex `#rrggbb`. This now also applies to persona colours, badge colours in layouts, the true and false colours of the boolean display and the item colours of a choice field. Before, these took any text.
admin: 🔁 Older MUI colour names (`blue`, `orange`, `deepOrange`, `blueGrey`, …) still work. herp turns them into the herp-ui colour they already looked like (`orange` becomes `amber`, `blueGrey` becomes `grey`) and stores that on the next save. This rewrite is deprecated and will be removed after the migration.
admin: 🎨 The built-in persona "Administration" is `red` now instead of `deepOrange`. It looks the same as before.
dev: 🧩 `apps/web/src/utils/colorValue.ts` has `cssColorOf` (the token colour for swatches, dots, icons and lines) and `chipColorOf` (the value for herp-ui chips and avatars). Both check the value with `isColorValue`. `resolveColorToHex`, `contrastText` and `resolvePersonaColor` are gone. The boolean display, the colour display, the item marker, the enumeration chip, the layout badge, the persona switcher, the menu chooser and the menu designer use the helpers. A web spec checks that herp-types and the herp-ui kit name the same ten colours and map the older names the same way.
dev: ✅ `FieldString` with `format: "color"` turns an older MUI name into its herp-ui colour in every mode, also on load, and refuses a value that is no colour on create and update. `FieldEnumeration` checks item colours with `isColorValue` (Joi) and serves them in their current form. The system field `color`, the badge colour and `trueColor` / `falseColor` of the boolean display have `format: "color"` now. `VocabularyResolver` stores an older name as its herp-ui colour.
