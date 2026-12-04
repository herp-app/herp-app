---
"api": minor
"web": minor
"herp-app": minor
"herp-widget": minor
---
user: 🕒 Every user can set an own time zone in the profile. Empty means the time zone of the tenant. Dates and times show in this zone everywhere in the app, no longer in the zone of the browser. A changed zone or language works right after saving the profile, without reloading the page.
user: 🕒 The date field picks a day in the user's zone, and a changed day keeps the time of day of the stored value.
dev: 🕒 New internal package `herp-times`: the shared time core (zone rule with `UTC` as last fallback, `todayIn`, `dayBounds`, `toInstant`, `toLocal`, `formatInZone` with the date-fns patterns herp uses). It never reads the zone of the process or the browser.
dev: 🕒 herp-app: `const time = await app.time(tenant?)` gives the time functions with the tenant's zone already set. The app needs `Content__system__tenants: read` in its manifest.
dev: 🕒 herp-widget 1.5.0: `herp-times` is a shared module, and the runtime has `useDisplayTimeZone()`. A widget formats dates with both and never with the browser zone.
