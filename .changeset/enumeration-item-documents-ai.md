---
"herp-app-ai": patch
---

admin: 🩹 The output schema of an AI step lists the keys of a choice field with their labels again with herp 0.14.0 or newer. That core gives the items as documents, and the schema showed "[object Object]" instead of the label. It now reads the label in both shapes, so it also works with an older core.
