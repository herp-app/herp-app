---
"api": patch
"web": patch
---

user: 📅 Typing or deleting the year in date fields works again — the picker no longer snaps back to the old value while you type, a cleared date really clears the field, and a half-typed date is only stored once it is complete.
admin: 🌍 The date input format and the date-time display format come from the translation strings `dateInputFormat` and `dateTimeFormat` (date-fns tokens, like `decimalSeparator`), so a language can use its own notation; the picker mask is derived from the input format. Unset keys keep `dd.MM.yyyy` / `dd.MM.yyyy HH:mm`.
