---
"api": patch
"web": patch
---
dev: ⚡ Document and block fields build their validation schema once per instance (per branch for blocks) and only re-stamp its path per call, instead of rebuilding it — every sub-field through getFieldInstance and Joi — on every validation of every read that arrived without a SchemaCache: single-record reads, reference resolution, deletes.
