---
"api": patch
"web": patch
---
admin: 🪪 A reference holding a value that is not a record id (a plain label, a stale token) fails as a validation error that names the field, the schema and the value, instead of a bare "input must be a 24 character hex string" server error.
