import type { PreparedFieldValues } from "../schemas/ISchema.js";
import UniqueViolationError from "../systemLogMessages/UniqueViolationError.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { releaseCounterDraws, type IPreparedCounters } from "./counterDraws.js";

/**
 * @file Runs a write whose generated values drew counter numbers in its preparation pass: a write
 * that fails gives the numbers back, and a write refused because a counter-filled value is already
 * taken (the counter is behind the data) draws again.
 */

/** How often a write is tried when a counter-filled value is already taken. */
const MAX_ATTEMPTS = 3;

/**
 * Prepares, then writes; see the file comment.
 *
 * @param label names the target in the log (e.g. the collection)
 * @param prepare the preparation pass — called again for every attempt, so each one draws anew
 * @param write builds and stores the record from a preparation result
 */
export async function writeWithCounters<T>(
    label: string,
    prepare: () => Promise<PreparedFieldValues>,
    write: (prepared: PreparedFieldValues) => Promise<T>,
): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        const prepared = await prepare();
        try {
            return await write(prepared);
        } catch (error) {
            const taken = takenCounterFields(error, prepared);
            if (taken.length === 0) {
                // Any other failure: nothing was stored, the numbers go back.
                await releaseCounterDraws(prepared);
                throw error;
            }
            // The numbers collided with stored data — giving them back would hand them out again.
            const counters = taken.map(({ field, names }) => `${field} (${names.join(", ")})`).join("; ");
            SystemLogMessageService.getInstance().log({
                message: attempt < MAX_ATTEMPTS
                    ? `Counter behind the data in ${label}: the drawn value of ${counters} is already taken — drawing again (attempt ${attempt + 1} of ${MAX_ATTEMPTS}).`
                    : `Counter behind the data in ${label}: the drawn value of ${counters} was taken ${MAX_ATTEMPTS} times in a row — raise the counter above the stored values (System → Counters).`,
                variant: "warning",
                source: "server",
                category: "data",
            });
            if (attempt >= MAX_ATTEMPTS) { throw error; }
        }
    }
}

/** The fields of a unique refusal that hold a counter-drawn value, with their counters. */
function takenCounterFields(error: unknown, prepared: PreparedFieldValues): Array<{ field: string; names: Array<string> }> {
    if (!(error instanceof UniqueViolationError) || error.fields.length === 0) { return []; }
    const taken: Array<{ field: string; names: Array<string> }> = [];
    for (const [path, result] of prepared) {
        const draws = (result as Partial<IPreparedCounters> | undefined)?.counterDraws;
        if (!Array.isArray(draws) || draws.length === 0) { continue; }
        const field = path.split("/").join(".");
        if (error.fields.includes(field)) {
            taken.push({ field, names: draws.map((draw) => draw.name) });
        }
    }
    return taken;
}
