import type { ILocalTurn } from "./chatState.js";

/**
 * @file The label the palette panel hands the host for its row "Continue: …" (`setResume`): the
 * last question of the conversation on one line, cut to 60 characters with an ellipsis. Without a
 * question there is no row.
 */

/** The longest label, the ellipsis included. */
const MAX_LABEL = 60;

/** The label of the conversation's row, or null when it has no question. */
export function resumeLabel(turns: ILocalTurn[]): string | null {
    const last = turns.at(-1)?.text.replace(/\s+/g, " ").trim() ?? "";
    if (!last) return null;
    return last.length > MAX_LABEL ? `${last.slice(0, MAX_LABEL - 1)}…` : last;
}
