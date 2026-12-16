import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { RANK_STEP, rankBetween } from "./rankBetween.js";

/**
 * @file Tests for rankBetween, the fractional rank of an item placed between two neighbours
 * (step sequences, later kanban and planner ranks).
 */

describe("rankBetween", () => {
    it("starts an empty sequence at one step", () => {
        assert.equal(rankBetween(), RANK_STEP);
        assert.equal(rankBetween(undefined, undefined, 10), 10);
    });

    it("appends one step after the last rank", () => {
        assert.equal(rankBetween(3), 3 + RANK_STEP);
        assert.equal(rankBetween(30, undefined, 10), 40);
        assert.equal(rankBetween(-5, undefined, 2), -3);
    });

    it("prepends one step before the first rank while that stays positive", () => {
        assert.equal(rankBetween(undefined, 5), 4);
        assert.equal(rankBetween(undefined, 30, 10), 20);
    });

    it("halves the first rank instead of reaching 0 or below", () => {
        assert.equal(rankBetween(undefined, 1), 0.5);
        assert.equal(rankBetween(undefined, 0.5), 0.25);
        assert.equal(rankBetween(undefined, 10, 10), 5);
        assert.equal(rankBetween(undefined, 3, 10), 1.5);
    });

    it("goes on below a first rank that is already 0 or negative", () => {
        assert.equal(rankBetween(undefined, 0), -RANK_STEP);
        assert.equal(rankBetween(undefined, -4, 2), -6);
    });

    it("takes the midpoint of two neighbours", () => {
        assert.equal(rankBetween(1, 2), 1.5);
        assert.equal(rankBetween(1, 1.5), 1.25);
        assert.equal(rankBetween(-3, 1), -1);
        assert.equal(rankBetween(10, 20, 100), 15);
    });

    it("takes the midpoint of neighbours too far apart to subtract", () => {
        const rank = rankBetween(-Number.MAX_VALUE, Number.MAX_VALUE);
        assert.equal(rank, 0);
    });

    it("keeps every repeated insert strictly between its neighbours until precision runs out", () => {
        let after = 2;
        let inserts = 0;
        for (;;) {
            const rank = rankBetween(1, after);
            if (rank === undefined) break;
            assert.ok(rank > 1 && rank < after);
            after = rank;
            inserts++;
        }
        // A double has 52 fraction bits, so halving the gap above 1 runs out after 52 inserts.
        assert.equal(inserts, 52);
    });

    it("returns undefined when no number lies between two adjacent ranks", () => {
        const next = 1 + Number.EPSILON;
        assert.equal(rankBetween(1, next), undefined);
        assert.equal(rankBetween(0, Number.MIN_VALUE), undefined);
    });

    it("returns undefined when the step no longer moves a rank", () => {
        assert.equal(rankBetween(2 ** 53), undefined);
        assert.equal(rankBetween(Number.MAX_VALUE), undefined);
        assert.equal(rankBetween(undefined, -(2 ** 53)), undefined);
        assert.equal(rankBetween(undefined, Number.MIN_VALUE), undefined);
    });

    it("returns undefined for equal neighbours, so the caller renumbers", () => {
        // Duplicate ranks arise when two concurrent inserts into the same gap both write its midpoint.
        assert.equal(rankBetween(2, 2), undefined);
        assert.equal(rankBetween(1.5, 1.5), undefined);
        assert.equal(rankBetween(0, 0), undefined);
        assert.equal(rankBetween(-3, -3, 10), undefined);
    });

    it("treats null like an absent neighbour", () => {
        assert.equal(rankBetween(null, null), RANK_STEP);
        assert.equal(rankBetween(4, null), 4 + RANK_STEP);
        assert.equal(rankBetween(null, 4), 4 - RANK_STEP);
    });

    it("throws when before lies above after", () => {
        assert.throws(() => rankBetween(3, 2), RangeError);
        assert.throws(() => rankBetween(1.5 + Number.EPSILON, 1.5), RangeError);
    });

    it("throws on a rank or step that is not a finite number", () => {
        assert.throws(() => rankBetween(Number.NaN), RangeError);
        assert.throws(() => rankBetween(undefined, Number.POSITIVE_INFINITY), RangeError);
        assert.throws(() => rankBetween(Number.NEGATIVE_INFINITY, 1), RangeError);
        assert.throws(() => rankBetween(1, 2, Number.NaN), RangeError);
    });

    it("throws on a step that is not positive", () => {
        assert.throws(() => rankBetween(1, undefined, 0), RangeError);
        assert.throws(() => rankBetween(undefined, undefined, -1), RangeError);
    });
});
