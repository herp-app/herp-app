---
"api": patch
"web": patch
---
dev: 🧯 A content list request cannot ask for more than 500 records per page, and the api accepts request bodies up to 16 MiB so a large record save no longer fails with a bare 413.
