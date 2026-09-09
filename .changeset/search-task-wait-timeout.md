---
"api": patch
"web": patch
---
admin: 🔍 Reindex and repair of the search no longer abort with "timeout of 5000ms has exceeded": the core waits up to ten minutes for each Meilisearch task instead of the SDK's five seconds, so large collections index in one run.
