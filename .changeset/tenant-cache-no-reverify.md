---
"api": patch
"web": patch
---
dev: ⚡ The default tenant is resolved once and held until a tenant is written, instead of re-verifying the cached id with a `countDocuments` on every request that carries no `X-Tenant` header. The content bus (`system/tenants` create/update/delete) and the install flow drop the cache.
