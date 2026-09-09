---
"api": patch
"web": patch
---
dev: ⚡ Resolving a field schema by type returns the static schema instead of deep-cloning a SchemaStarter with its whole Joi graph on every reference resolution of a field, and `partialSchema` copies the schema shallowly instead of deep-cloning a field tree it replaces anyway.
