/**
 * @file Fractional ranks: the rank of an item placed between two neighbours, so that a move or an
 * insert writes one record instead of renumbering the list. Used for step sequences and later for
 * kanban and planner ranks.
 */

/** Distance between neighbouring ranks of a freshly numbered list, and the first rank of an empty one. */
export const RANK_STEP = 1;

function assertFinite(name: string, value: number | undefined): void {
    if (value !== undefined && !Number.isFinite(value)) {
        throw new RangeError(`rankBetween: ${name} must be a finite number, got ${value}`);
    }
}

/**
 * The rank for an item placed between `before` (the rank of the item that will precede it) and
 * `after` (the rank of the item that will follow it). An absent neighbour is `undefined` or `null`.
 *
 * - no neighbours (empty list): `step`
 * - only `before` (append): `before + step`
 * - only `after` (prepend): `after - step` while that stays above 0, otherwise `after / 2`, so a
 *   list whose ranks start positive never reaches 0 or below. A first rank that already is 0 or
 *   negative steps on downwards (`after - step`), the list holds such ranks anyway.
 * - both: the midpoint
 *
 * Returns `undefined` when no representable number lies strictly between the bounds (the bounds
 * are equal, repeated inserts at the same place have used up the float precision, or the step no
 * longer moves a rank that large): the caller then renumbers the list, e.g. to `step, 2 * step, …`.
 *
 * Throws a RangeError when `before > after` (an inverted pair is a caller bug), when a rank or the
 * step is not a finite number, and when the step is not positive.
 */
export function rankBetween(before?: number | null, after?: number | null, step: number = RANK_STEP): number | undefined {
    const lower = before ?? undefined;
    const upper = after ?? undefined;
    assertFinite("before", lower);
    assertFinite("after", upper);
    assertFinite("step", step);
    if (step <= 0) {
        throw new RangeError(`rankBetween: step must be positive, got ${step}`);
    }

    if (lower !== undefined && upper !== undefined) {
        if (lower > upper) {
            throw new RangeError(`rankBetween: before (${lower}) must not lie above after (${upper})`);
        }
        // Equal neighbours (two concurrent inserts into one gap both wrote its midpoint) leave no
        // room between them: renumber, like any other exhausted gap.
        if (lower === upper) {
            return undefined;
        }
        // Halving the distance avoids overflowing a sum; only bounds near ±MAX_VALUE overflow the
        // distance itself, and their halves cannot.
        let rank = lower + (upper - lower) / 2;
        if (!Number.isFinite(rank)) {
            rank = lower / 2 + upper / 2;
        }
        return rank > lower && rank < upper ? rank : undefined;
    }

    if (lower !== undefined) {
        const rank = lower + step;
        return Number.isFinite(rank) && rank > lower ? rank : undefined;
    }

    if (upper !== undefined) {
        if (upper > 0) {
            const stepped = upper - step;
            const rank = stepped > 0 ? stepped : upper / 2;
            return rank > 0 && rank < upper ? rank : undefined;
        }
        const rank = upper - step;
        return Number.isFinite(rank) && rank < upper ? rank : undefined;
    }

    return step;
}
