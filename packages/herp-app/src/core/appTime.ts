import {
    assertTimeZone,
    dayBounds,
    formatInZone,
    toInstant,
    toLocal,
    todayIn,
    type Day,
    type DayBounds,
    type InstantInput,
    type LocalDateTime,
} from "herp-times";

/**
 * @file The object `app.time()` gives: the functions of herp-times with the zone of a tenant
 * already set. Each function takes another zone as the last argument. Nothing here uses the zone
 * of the process. The clock can be injected, so a spec can stand at any moment.
 */

/** Where the zone of an app time comes from. "fallback" means the tenant has no valid zone. */
export type AppTimeSource = "tenant" | "fallback";

/** The locale of `format` when none is given. The pattern names are English as well. */
export const DEFAULT_FORMAT_LOCALE = "en-US";

/** Options of {@link createAppTime}. */
export interface IAppTimeOptions {
    /** The clock in epoch milliseconds. Default is Date.now. */
    now?: () => number;
    /** Where the zone comes from. Default is "tenant". */
    source?: AppTimeSource;
}

/** Time functions with a zone already set. Each one takes another zone as the last argument. */
export interface IAppTime {
    /** The zone the functions use when no zone is given. */
    readonly zone: string;
    /** "tenant" when the zone is the tenant's, "fallback" when the tenant has no valid zone. */
    readonly source: AppTimeSource;
    /** The calendar day "YYYY-MM-DD" in the zone right now. */
    today(zone?: string): Day;
    /** The first moment of the day in the zone and the first moment of the next day. */
    dayBounds(day: Day, zone?: string): DayBounds;
    /** The moment of a local time "YYYY-MM-DDTHH:mm[:ss]" in the zone. */
    toInstant(local: LocalDateTime, zone?: string): Date;
    /** The local time "YYYY-MM-DDTHH:mm[:ss]" of a moment in the zone. */
    toLocal(instant: InstantInput, zone?: string): LocalDateTime;
    /** A moment as text in the zone, with a date-fns like pattern or Intl options. Locale default is en-US. */
    format(instant: InstantInput, patternOrOptions: string | Intl.DateTimeFormatOptions, locale?: string, zone?: string): string;
}

/**
 * Time functions with `zone` already set.
 *
 * @throws RangeError when `zone` is not a valid time zone
 */
export function createAppTime(zone: string, options?: IAppTimeOptions): IAppTime {
    const ownZone = assertTimeZone(zone);
    const now = options?.now ?? Date.now;
    return {
        zone: ownZone,
        source: options?.source ?? "tenant",
        today: (other?: string) => todayIn(other ?? ownZone, now()),
        dayBounds: (day: Day, other?: string) => dayBounds(day, other ?? ownZone),
        toInstant: (local: LocalDateTime, other?: string) => toInstant(local, other ?? ownZone),
        toLocal: (instant: InstantInput, other?: string) => toLocal(instant, other ?? ownZone),
        format: (instant: InstantInput, patternOrOptions: string | Intl.DateTimeFormatOptions, locale?: string, other?: string) =>
            formatInZone(instant, other ?? ownZone, locale ?? DEFAULT_FORMAT_LOCALE, patternOrOptions),
    };
}
