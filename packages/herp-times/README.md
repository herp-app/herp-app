<p align="center">
  <a href="https://herp.app"><img src="https://raw.githubusercontent.com/herp-app/herp-app/main/docs/assets/herp-logo.png" alt="herp" width="96" height="96"></a>
</p>

# herp-times

Days, local times and moments in a time zone, for [herp](https://herp.app) and its apps.

Every function takes the zone as a parameter. Nothing reads the zone of the process or the browser,
so a server in UTC and a browser in Berlin get the same day. It runs in Node and in the browser.

## Install

```bash
npm install herp-times
```

## Use

```ts
import { addMonths, dayBounds, formatInZone, startOfWeek, toInstant, toLocal, todayIn } from "herp-times";

const zone = "Europe/Berlin";

// Days are plain "YYYY-MM-DD" strings.
todayIn(zone);                                        // today's date in Berlin
addMonths("2026-01-31", 1);                           // "2026-02-28"
startOfWeek("2026-12-17", 1);                         // "2026-12-14", the Monday

// A local time and the moment it means.
toInstant("2026-07-01T08:30", zone).toISOString();    // "2026-07-01T06:30:00.000Z"
toLocal("2026-07-01T06:30:00.000Z", zone);            // "2026-07-01T08:30"

// The start of a day and of the next one, so a day with a clock change has 23 or 25 hours.
dayBounds("2026-03-29", zone);

// Print a moment, with a pattern or with Intl options.
formatInZone("2026-07-01T06:30:00.000Z", zone, "de-DE", "dd.MM.yyyy HH:mm");   // "01.07.2026 08:30"
```

## What is in it

| Area | Functions |
| --- | --- |
| Days | `todayIn`, `addDays`, `addMonths`, `daysBetween`, `dayOfWeek`, `startOfWeek`, `startOfMonth`, `dayBounds` |
| Local time and moments | `toInstant`, `toLocal`, `minutesOfDay` |
| Format | `formatInZone`, `formatRangeInZone` |
| Zones | `resolveTimeZone`, `isTimeZone`, `assertTimeZone`, `FALLBACK_TIME_ZONE` |
| Date ranges | `validateDateRange`, `deriveDateRange`, `occurrencesInWindow` for calendars |

A value that is no valid day, time or zone throws a `RangeError` with the value in the message.

## License

Apache License 2.0, see [LICENSE](https://github.com/herp-app/herp-app/blob/main/packages/herp-times/LICENSE).
It gives no right to use the names and logos "herp" and "hERP" for your own product or service.
