---
"api": patch
"web": patch
---
user: ⚡ A reference field loads its option list when the picker opens (or a search term is typed) instead of the moment the form renders, so a form with many reference fields no longer fires one list request per field before the record itself has arrived. The selected value still displays through its own lookup.
