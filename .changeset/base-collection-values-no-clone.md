---
"api": patch
"web": patch
---
dev: ⚡ `BaseCollection.values` returns the live values (typed readonly) instead of a deep clone on every access; `cloneValues()` stays the explicit copy. Every domain class already read its values without a clone — the plain BaseCollections that still cloned were the throwaway results of `Schema.build` and `SchemaStarter.build`, so every content build, every nested document validation and every Field construction copied its whole output once just to read it.
