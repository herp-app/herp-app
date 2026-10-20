import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FIRED_JOBS_CAPACITY, createIdRing } from "./idRing";

/**
 * @file Tests for idRing, the fired-jobs and handled-tasks ring: bounded, oldest out first,
 * re-adding refreshes an id, empty ids are ignored.
 */

describe("createIdRing", () => {
    it("remembers ids in insertion order", () => {
        const ring = createIdRing(3);
        ring.add("a");
        ring.add("b");
        assert.equal(ring.has("a"), true);
        assert.equal(ring.has("c"), false);
        assert.deepEqual(ring.values(), ["a", "b"]);
    });

    it("drops the oldest id beyond the capacity", () => {
        const ring = createIdRing(2);
        ring.add("a");
        ring.add("b");
        ring.add("c");
        assert.equal(ring.has("a"), false);
        assert.deepEqual(ring.values(), ["b", "c"]);
    });

    it("moves a re-added id to the newest end, so it outlives older ones", () => {
        const ring = createIdRing(2);
        ring.add("a");
        ring.add("b");
        ring.add("a");
        ring.add("c");
        assert.deepEqual(ring.values(), ["a", "c"]);
    });

    it("ignores empty ids and clamps a capacity below one", () => {
        const ring = createIdRing(0);
        ring.add("");
        assert.deepEqual(ring.values(), []);
        ring.add("a");
        ring.add("b");
        assert.deepEqual(ring.values(), ["b"]);
    });

    it("holds the last 20 fired jobs", () => {
        const ring = createIdRing(FIRED_JOBS_CAPACITY);
        for (let index = 0; index < 25; index += 1) ring.add(`job-${index}`);
        assert.equal(ring.values().length, 20);
        assert.equal(ring.has("job-4"), false);
        assert.equal(ring.has("job-5"), true);
        assert.equal(ring.has("job-24"), true);
    });
});
