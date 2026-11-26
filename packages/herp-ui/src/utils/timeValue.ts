import { CalendarDateTime, Time, parseDateTime, parseTime } from "@internationalized/date";

/**
 * @file The plain time values of herp-ui's TimeField and DateTimePicker. A time is the text "HH:mm"
 * (24 h), a local date time the text "YYYY-MM-DDTHH:mm". Both have no zone: herp-ui never converts
 * between zones, the caller does it with herp-times. A text with a zone or an offset is not read.
 * Seconds are dropped. `normalize` rounds the minutes to a step and holds a value between min and
 * max. One object per value kind (`TIME_VALUE`, `DATE_TIME_VALUE`) lets the field code stay the same
 * for both. Internal, not exported from the package.
 */

/** How a minute goes to the step: the arrow keys go to the next or previous step, typing to the nearest. */
export type StepDirection = "up" | "down" | "nearest";

export interface NormalizeOptions<T> {
    /** Minutes between two allowed times. 1 (or less) allows every minute. */
    step: number;
    direction: StepDirection;
    min?: T | null;
    max?: T | null;
}

/** One kind of time value: how to read, write, compare and round it. */
export interface TimeValueKind<T> {
    /** The text as a value, null for empty or unreadable text. */
    parse(text: string | null | undefined): T | null;
    format(value: T): string;
    /** The same minute (seconds do not count). */
    same(a: T, b: T): boolean;
    /** True while the value is still being typed (a year below 1000), so it is never reported. */
    isHalfTyped(value: T): boolean;
    /** The value rounded to the step and held between min and max. */
    normalize(value: T, options: NormalizeOptions<T>): T;
}

export interface SteppedMinute {
    minute: number;
    /** The step after the last of the hour is minute 0 of the next hour. */
    nextHour: boolean;
}

function pad(value: number): string {
    return String(value).padStart(2, "0");
}

/**
 * The minute on the step. "up" and "down" stay in the hour, as React Aria's arrow keys do (they
 * turn 59 into 00 of the same hour). "nearest" rounds a half step up and may reach the next hour.
 */
export function stepMinute(minute: number, step: number, direction: StepDirection): SteppedMinute {
    const size = Math.min(60, Math.floor(step));
    if (!(size > 1) || minute % size === 0) {
        return { minute, nextHour: false };
    }
    const below = Math.floor(minute / size) * size;
    const above = below + size;
    if (direction === "down") {
        return { minute: below, nextHour: false };
    }
    if (direction === "up") {
        return { minute: above >= 60 ? 0 : above, nextHour: false };
    }
    if (minute - below < above - minute) {
        return { minute: below, nextHour: false };
    }
    return above >= 60 ? { minute: 0, nextHour: true } : { minute: above, nextHour: false };
}

function clamp<T extends Time | CalendarDateTime>(value: T, min: T | null | undefined, max: T | null | undefined, compare: (a: T, b: T) => number): T {
    if (min && compare(value, min) < 0) {
        return min;
    }
    if (max && compare(value, max) > 0) {
        return max;
    }
    return value;
}

export const TIME_VALUE: TimeValueKind<Time> = {
    parse(text) {
        // parseTime takes "09:05" and "09:05:30", but also "09" alone, which is no herp time.
        if (!text || !/^\d{2}:\d{2}/.test(text)) {
            return null;
        }
        try {
            const time = parseTime(text);
            return new Time(time.hour, time.minute);
        } catch {
            return null;
        }
    },
    format(value) {
        return `${pad(value.hour)}:${pad(value.minute)}`;
    },
    same(a, b) {
        return a.hour === b.hour && a.minute === b.minute;
    },
    isHalfTyped() {
        return false;
    },
    normalize(value, options) {
        const stepped = stepMinute(value.minute, options.step, options.direction);
        let next = value.set({ minute: stepped.minute });
        if (stepped.nextHour) {
            // A time has no next day: 23:53 rounds down to 23:45, not to 00:00.
            next = value.hour === 23
                ? value.set({ minute: stepMinute(value.minute, options.step, "down").minute })
                : next.add({ hours: 1 });
        }
        return clamp(next, options.min, options.max, (a, b) => a.compare(b));
    },
};

export const DATE_TIME_VALUE: TimeValueKind<CalendarDateTime> = {
    parse(text) {
        if (!text) {
            return null;
        }
        try {
            const value = parseDateTime(text);
            return new CalendarDateTime(value.year, value.month, value.day, value.hour, value.minute);
        } catch {
            return null;
        }
    },
    format(value) {
        return `${value.toString().slice(0, 10)}T${pad(value.hour)}:${pad(value.minute)}`;
    },
    same(a, b) {
        return a.compare(b.set({ second: a.second, millisecond: a.millisecond })) === 0;
    },
    isHalfTyped(value) {
        return value.year < 1000;
    },
    normalize(value, options) {
        const stepped = stepMinute(value.minute, options.step, options.direction);
        let next = value.set({ minute: stepped.minute });
        if (stepped.nextHour) {
            next = next.add({ hours: 1 });
        }
        return clamp(next, options.min, options.max, (a, b) => a.compare(b));
    },
};
