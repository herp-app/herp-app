---
"api": patch
"web": patch
---
dev: ⚡ The authenticated user is held for fifteen seconds per hid (concurrent requests share one load) and dropped on any write to users or roles, instead of being read and schema-built from the database on every request; an api-key socket verifies its signature once a minute instead of on every message.
