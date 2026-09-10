---
"api": patch
"web": patch
---
dev: ⚡ A content list matches on stored fields before its backwards-reference `$lookup`s run and only the conditions on looked-up fields after them, so the lookups join the filtered set instead of the whole collection.
