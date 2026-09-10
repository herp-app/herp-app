---
"api": patch
"web": patch
---
dev: ⚡ At runtime — no designer store, no pending change, no saved snapshot — a field display renders the embedded field as is instead of walking the designer hydration for every cell; table rows are memoised and resolve their entity keys through a map instead of scanning every entity field per cell.
