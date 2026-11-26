/**
 * @file The entry of herp-times, the shared time core of herp. api, web, herp-app and app widgets
 * use the same functions, so a day or a time in a zone is the same everywhere. Every function takes
 * the zone as a parameter. Nothing here reads the zone of the process or the browser. The dateRange
 * rules (check, derived moments, range text) live here too, so the api and the widgets agree.
 * occurrencesInWindow gives the occurrences of a dateRange in a window for a calendar.
 */

export { FALLBACK_TIME_ZONE, assertTimeZone, isTimeZone, resolveTimeZone } from "./zone.js";
export { addDays, addMonths, dayBounds, dayOfWeek, daysBetween, startOfMonth, startOfWeek, todayIn, type Day, type DayBounds } from "./day.js";
export { minutesOfDay, toInstant, toLocal, type InstantInput, type LocalDateTime } from "./convert.js";
export { formatInZone, formatRangeInZone, type InstantRange } from "./format.js";
export {
    DATE_RANGE_PROBLEM_CODES,
    DATE_RANGE_PROBLEM_MESSAGES,
    addLocalSeconds,
    canonicalTimeZone,
    deriveDateRange,
    localSecondsBetween,
    validateDateRange,
    type DateRangeProblem,
    type DateRangeProblemCode,
    type DateRangeValue,
    type DerivedDateRange,
} from "./dateRange.js";
export { occurrencesInWindow, type DateRangeOccurrence, type OccurrenceWindow } from "./occurrences.js";
