---
"api": minor
"web": minor
---
user: 🕒 A date field can show and edit the time too. The date input widget has the option "with time" (and a minute step). The time shows and is written in the user's time zone.
dev: 🕒 herp-ui has `TimeField` and `DateTimePicker` (React Aria). Their values are plain local texts (`HH:mm`, `YYYY-MM-DDTHH:mm`), the caller converts with herp-times.
