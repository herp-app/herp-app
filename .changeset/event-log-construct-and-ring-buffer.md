---
"api": patch
"web": patch
---
dev: ⚡ Event log entries are constructed instead of schema-built on every emit (each content write emits one carrying the full before/after documents), and the in-memory history now keeps the newest 100 events instead of the oldest.
