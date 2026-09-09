---
"api": patch
"web": patch
---
dev: ⏱️ Every REST response carries a `Server-Timing` header (auth, tenant, db, build, populate, permission, total) so a slow request can be attributed in the browser's network panel without a profiler. The accumulator travels through an AsyncLocalStorage, so instrumented spots need no request handle and run untimed outside a request.
