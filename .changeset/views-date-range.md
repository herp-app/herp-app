---
"api": minor
"web": minor
---
user: 📅 New field type "Date range": a start and an end, with time or all day, in a time zone. It is edited through a calendar button and shown as a short range text in the user's time zone.
user: 🐛 A date-only field cuts a moment to its day in the tenant's time zone, no longer in the server's. Table columns of a measure sort by the amount.
dev: 📅 `dateRange` stores the local times and the zone as the truth (`startLocal`, `endLocal`, `timeZone`, `allDay`). The server derives `start`, `end` and `seriesEnd` for index and window queries. A value without a zone gets the zone of the record's tenant on every write path (content, config files, askUser forms, asset metadata).
dev: 🏢 `TenantService` gives the default tenant and the zone of a tenant (cached). Asset metadata now stores the built values of the declared fields.
dev: 🧩 herp-ui has a `DateRangeField` (range text + popover with all day, start, end, seconds and zone), the `dateRange` input widget is built on it.
dev: 🐛 Shared documents and version snapshots compare dates as ISO texts, so a date no longer makes one patch op per character.
