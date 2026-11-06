---
"api": patch
"web": patch
---
admin: 🧰 a bulk edit takes only the fields and operations the bulk form offers. other paths answer 400, also `__proto__` or a keyValue.
admin: 🗑️ a create or update that changes `deleted` needs the right to delete the record. sending back the read value still works, and filters on `deleted` too.
