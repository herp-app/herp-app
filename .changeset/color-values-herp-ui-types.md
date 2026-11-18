---
"herp-types": minor
---

dev: 🎨 `isColorValue` now takes the ten herp-ui colours (`COLOR_ACCENT_NAMES`), the semantic names (`COLOR_SEMANTIC_NAMES`: `info`, `success`, `warning`, `error`) and `#rrggbb`. MUI colour names are no longer valid. `COLOR_THEME_ROLES` and `COLOR_PALETTE_NAMES` are gone.
dev: 🔁 New `toColorValue` turns an older MUI colour name into its herp-ui colour (`LEGACY_COLOR_ALIASES`, deprecated). Call it before `isColorValue` wherever stored values are read or written.
