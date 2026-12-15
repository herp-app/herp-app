---
"herp-app-ordermanagement": patch
---

🔗 A tier with a typed price no longer turns into a linked tier on save. Adding a smaller quantity in front of linked tiers, or setting a linked tier by hand again, saved the first tier as linked, because the save took over what the tier at the same place had before. Now a saved price table replaces its tiers as a whole.
