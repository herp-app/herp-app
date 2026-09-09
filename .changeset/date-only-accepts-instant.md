---
"api": patch
"web": patch
---
admin: 📅 A calendar-date field (`dateOnly`) accepts an ISO date-time and collapses it to its calendar day, so a filter or workflow value like `{{date(now-5y)}}` validates instead of failing with "is not a valid date (expected YYYY-MM-DD)". Timeline sources, display filters and workflows writing such fields work again.
