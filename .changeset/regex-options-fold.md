---
"api": patch
"web": patch
---
user: 🔤 A "contains" filter with regex options no longer fails with "options set in both $regex and $options": the options become the pattern's flags before the query reaches the database.
