import type { CounterPeriod } from "herp-types";
import { format } from "date-fns";

/**
 * @file The key of the period a counter value counts in. A counter with a period starts again at
 * 1 as soon as the key of the current period differs from the stored one.
 */

/**
 * The key of the period `date` falls in, or null for a counter without a period. Weeks are ISO
 * weeks with their week-numbering year — the same weeks `{{date(YY)}}{{date(ww)}}` formats
 * (herp-expressions), so a weekly serial and its counter turn over on the same Monday.
 *
 * @param period the counter's period; undefined = never resets
 * @param date the moment of the draw, in the process timezone
 */
export function periodKeyOf(period: CounterPeriod | undefined, date: Date): string | null {
    switch (period) {
        case "day":
            return format(date, "yyyy-MM-dd");
        case "week":
            return format(date, "RRRR-'W'II");
        case "month":
            return format(date, "yyyy-MM");
        case "year":
            return format(date, "yyyy");
        default:
            return null;
    }
}
