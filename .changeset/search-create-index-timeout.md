---
"api": patch
---

user: 🐛 A repair of the search index no longer stops with an error on a busy search engine. Before, it often stopped right after a type with many removed entries, and the types after it were not repaired.
dev: 🐛 `MeilisearchAdapter.defineIndex` gives `createIndex(...).waitTask()` the adapter's wait options (10 minutes). The Meilisearch SDK (0.58, still in 0.63) does not pass the client's `defaultWaitOptions` to `createIndex`, so it gave up after 5 s while the task still waited in the queue.
