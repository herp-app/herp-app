---
"api": patch
"web": patch
---

admin: 🐛 A document field laid out by its own layout now keeps the settings of each placed sub-field: label position, visibility condition, widget and read widget. Before, the designer offered them, but the save dropped label position, visibility and read widget, and the page ignored all of them.
dev: 🐛 The layout slots of the document widget types (`documentDefault` input and display) accept the same per-placement overrides as the `layouts` slots of forms and displays, built by the new shared `buildSlotOverrideFields`. The web document widgets hand the whole slot mappings to the layout, and the embedded layout editor reads and writes them through `placementOverridesFromSlot` / `placementToSlotMapping`.
