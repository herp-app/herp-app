---
"api": patch
"web": patch
---
dev: 🧹 New untranslated keys are collected and written once per language every two seconds instead of rewriting the whole untranslated catalog for every single key, which raced the previous unawaited write on the same file.
