---
"herp-types": minor
---

dev: 📦 Code that only the core, the phone app and herp Cloud share moved out of herp-types into the new private package herp-core, licensed like the core. `herp-types/cloud` keeps only the app prefixes an app manifest asks for, the rest of the herp Cloud contract is `herp-core/cloud`. The phone shell entry `herp-types/mobile` is now `herp-core/mobile`, and the new entry `herp-types/slim` holds the dependency-free hid helpers, tenant header and workflow task readers. Schema composition, field state, the schema runner, the permission schema, layout rules, filter operators, composite fields and some smaller helpers moved to herp-core as well. Apps use none of them, so nothing changes for apps.
