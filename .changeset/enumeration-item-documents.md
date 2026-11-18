---
"api": minor
"web": minor
---

user: 🏷️ Values of a choice field can now show as chips in the colour and with the icon of their item. The Tags widgets do this, and the new "Tag" display shows one value as a chip. The dropdown of a choice field shows each item with a dot or its icon in the item's colour.
admin: 🎨 In the field designer every item of a choice field (enumeration) now has a label, a colour (from the colour picker) and an icon. Before, an item was only its label.
admin: ⚠️ The core now gives every item of a choice field as a document (`{ label, color, icon, … }`), also the items that come from a list. Before, an item was its label as text. An app that still reads an item as text shows "[object Object]". Update the ordermanagement app and the AI app together with this core.
admin: ⚠️ The "colors" option of the Tags widgets (input and display) is gone. Set the colour on the items of the field instead. A configuration that still has "colors" loads, but its tags show without colour.
admin: 🎨 The user type field has a colour per type: Human, App and Technical show in their own colours.
dev: 🧩 `FieldEnumeration` takes an item as a document or as the label alone (Joi accepts both) and serves every item as a document in `getDefinition`. A list-fed enumeration takes the whole list item without its key, so `symbol`, `active`, `factor` and the other item fields reach the client. The label alone stays valid in ymls and code.
dev: 🏷️ New display widget type `DisplayEnumerationTag` (`tagDisplay`) with the web widget `FieldEnumerationTag`. New in the web: `EnumerationChip` and `EnumerationItemMarker`. The tags widget types no longer have a `colors` map, the colour comes from the item or from `itemsMeta`.
dev: 📚 Read enumeration items only with `enumerationItem`, `enumerationItems` and `enumerationItemLabel` from `herp-types/utils`. They take both shapes.
