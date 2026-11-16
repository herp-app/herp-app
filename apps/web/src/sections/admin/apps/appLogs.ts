import type { IAppLogLine } from "herp-types";

/**
 * @file Pure helpers of the container log tab (AppManageLogs). The server writes every time in one
 * fixed form (UTC, nine digits after the second), so two times compare as strings. A live poll
 * asks for the lines since the time of the last line the tab has. Docker sends that line again, so
 * the merge drops every line that is not newer. Without any time a poll reads the whole tail again
 * and its answer takes the place of the old lines.
 *
 * A known limit of live mode: docker stamps stdout and stderr apart before it writes them, so a
 * line can land in the log a little after a newer one. When a poll ran in between, that line is
 * older than the last one the tab has and does not show. Two lines with the very same time across
 * two polls are lost the same way. Reload reads the whole tail and shows them.
 *
 * Each line gets a key that does not depend on its place in the list (see logLineKeys).
 */

/** How often the live log asks for new lines. */
export const APP_LOG_POLL_INTERVAL = 3000;

/** The tails a viewer can pick, the first one is the default. */
export const APP_LOG_TAILS = [200, 1000, 5000] as const;

/** The time of the last line that has one, for the next `since`. */
export function lastLogTime(lines: Array<IAppLogLine>): string | undefined {
    for (let index = lines.length - 1; index >= 0; index--) {
        if (lines[index].time) {
            return lines[index].time;
        }
    }
    return undefined;
}

/**
 * The lines the tab has plus the newer ones of a poll, at most `max` of them (the last ones). The
 * same array comes back when nothing is new, so the view does not render again.
 */
export function mergeLogLines(previous: Array<IAppLogLine>, incoming: Array<IAppLogLine>, max: number): Array<IAppLogLine> {
    const last = lastLogTime(previous);
    if (last === undefined) {
        // No time to ask since, so the poll read the whole tail again. It takes the place of the old lines.
        return previous.length === 0 && incoming.length === 0 ? previous : lastOf(incoming, max);
    }
    const newer = incoming.filter((entry) => entry.time > last);
    if (newer.length === 0) {
        return previous;
    }
    return lastOf([...previous, ...newer], max);
}

/** The last `max` lines. */
function lastOf(lines: Array<IAppLogLine>, max: number): Array<IAppLogLine> {
    return lines.length > max ? lines.slice(lines.length - max) : lines;
}

/**
 * A React key for each line: its time, its stream and how many lines with the same time and stream
 * come before it. The key does not use the place in the list, so when the tail pushes old lines out
 * at the front, the lines that stay keep their keys and are not built again.
 */
export function logLineKeys(lines: Array<IAppLogLine>): Array<string> {
    const seen = new Map<string, number>();
    return lines.map((entry) => {
        const base = `${entry.time}|${entry.stream}`;
        const count = seen.get(base) ?? 0;
        seen.set(base, count + 1);
        return `${base}|${count}`;
    });
}

/** The lines that hold the filter text, in any case. An empty filter keeps them all. */
export function filterLogLines(lines: Array<IAppLogLine>, filter: string): Array<IAppLogLine> {
    const needle = filter.trim().toLowerCase();
    if (!needle) {
        return lines;
    }
    return lines.filter((entry) => entry.line.toLowerCase().includes(needle));
}
