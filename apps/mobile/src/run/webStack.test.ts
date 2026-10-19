import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MobileScreen } from "herp-types/mobile";
import {
    EMPTY_STACK,
    MAX_VISIBLE_DEPTH,
    clear,
    dropContinuing,
    dropHidden,
    hasActivePage,
    hiddenEntry,
    markContinuing,
    navigate,
    pop,
    prewarm,
    reveal,
    topEntry,
    visibleEntries,
    type IWebStack,
} from "./webStack";

/**
 * @file Tests for the webStack state functions: prewarm/reveal, task chains, navigate and the depth
 * cap, pop, dropContinuing and clear.
 */

const TASK_A: MobileScreen = { kind: "task", taskHid: "WorkflowTask.aaaaaaaaaaaaaaaaaaaaaaaa" };
const TASK_B: MobileScreen = { kind: "task", taskHid: "WorkflowTask.bbbbbbbbbbbbbbbbbbbbbbbb" };
const DISPLAY_1: MobileScreen = { kind: "display", contentHid: "Content__x__y.111111111111111111111111" };
const DISPLAY_2: MobileScreen = { kind: "display", contentHid: "Content__x__y.222222222222222222222222" };

function keys(stack: IWebStack): string[] {
    return stack.entries.map((entry) => `${entry.key}:${entry.visible ? "v" : "h"}${entry.continuing ? "c" : ""}`);
}

describe("webStack", () => {
    it("prewarms one hidden page and keeps it when prewarmed again", () => {
        const warmed = prewarm(EMPTY_STACK);
        assert.equal(warmed.entries.length, 1);
        assert.equal(hiddenEntry(warmed)?.screen, undefined);
        assert.equal(topEntry(warmed), undefined);
        assert.equal(prewarm(warmed), warmed);
    });

    it("reveals a task in the prewarmed page, keeping its key", () => {
        const warmed = prewarm(EMPTY_STACK);
        const key = warmed.entries[0]!.key;
        const shown = reveal(warmed, TASK_A);
        assert.deepEqual(keys(shown), [`${key}:v`]);
        assert.deepEqual(topEntry(shown)?.screen, TASK_A);
        assert.equal(hiddenEntry(shown), undefined);
    });

    it("reveals in a new page when nothing is prewarmed (Open tasks)", () => {
        const shown = reveal(EMPTY_STACK, TASK_A);
        assert.equal(visibleEntries(shown).length, 1);
        assert.deepEqual(shown.entries[0]!.screen, TASK_A);
        assert.equal(shown.nextId, EMPTY_STACK.nextId + 1);
    });

    it("chains: submitted page continues, the next task swaps in the prewarmed page", () => {
        let stack = reveal(prewarm(EMPTY_STACK), TASK_A);
        const first = topEntry(stack)!.key;
        stack = prewarm(markContinuing(stack, first));
        assert.equal(hasActivePage(stack), false);
        const second = hiddenEntry(stack)!.key;
        assert.deepEqual(keys(stack), [`${first}:vc`, `${second}:h`]);

        stack = reveal(stack, TASK_B);
        assert.deepEqual(keys(stack), [`${second}:v`]);
        assert.deepEqual(topEntry(stack)?.screen, TASK_B);
        assert.equal(hasActivePage(stack), true);
    });

    it("navigate from a task pushes a display before the hidden page", () => {
        let stack = prewarm(reveal(EMPTY_STACK, TASK_A));
        const task = visibleEntries(stack)[0]!.key;
        stack = navigate(stack, task, DISPLAY_1);
        assert.equal(visibleEntries(stack).length, 2);
        assert.deepEqual(topEntry(stack)?.screen, DISPLAY_1);
        assert.equal(stack.entries[stack.entries.length - 1]!.visible, false);
    });

    it("navigate from a display replaces it with a new page", () => {
        let stack = reveal(EMPTY_STACK, TASK_A);
        const task = topEntry(stack)!.key;
        stack = navigate(stack, task, DISPLAY_1);
        const display = topEntry(stack)!.key;
        stack = navigate(stack, display, DISPLAY_2);
        const visible = visibleEntries(stack);
        assert.equal(visible.length, MAX_VISIBLE_DEPTH);
        assert.equal(visible[0]!.key, task);
        assert.notEqual(visible[1]!.key, display);
        assert.deepEqual(visible[1]!.screen, DISPLAY_2);
    });

    it("never grows past the maximum depth", () => {
        let stack = reveal(EMPTY_STACK, TASK_A);
        const task = topEntry(stack)!.key;
        stack = navigate(stack, task, DISPLAY_1);
        stack = navigate(stack, task, DISPLAY_2);
        assert.equal(visibleEntries(stack).length, MAX_VISIBLE_DEPTH);
        assert.deepEqual(topEntry(stack)?.screen, DISPLAY_2);
    });

    it("ignores navigation from hidden, continuing or unknown pages", () => {
        const warmed = prewarm(EMPTY_STACK);
        assert.equal(navigate(warmed, warmed.entries[0]!.key, DISPLAY_1), warmed);
        const shown = reveal(EMPTY_STACK, TASK_A);
        const continuing = markContinuing(shown, topEntry(shown)!.key);
        assert.equal(navigate(continuing, topEntry(continuing)!.key, DISPLAY_1), continuing);
        assert.equal(navigate(shown, "web-999", DISPLAY_1), shown);
    });

    it("pop removes a page and what is above it, keeping the hidden page", () => {
        let stack = reveal(EMPTY_STACK, TASK_A);
        const task = topEntry(stack)!.key;
        stack = prewarm(navigate(stack, task, DISPLAY_1));
        const display = topEntry(stack)!.key;
        const popped = pop(stack, display);
        assert.equal(topEntry(popped)?.key, task);
        assert.ok(hiddenEntry(popped));
        const empty = pop(stack, task);
        assert.equal(visibleEntries(empty).length, 0);
        assert.ok(hiddenEntry(empty));
        assert.equal(hiddenEntry(pop(stack, hiddenEntry(stack)!.key)), undefined);
    });

    it("dropContinuing keeps an active page and drops a continuing one", () => {
        const shown = prewarm(reveal(EMPTY_STACK, TASK_A));
        assert.equal(dropContinuing(shown), shown);
        const continuing = markContinuing(shown, topEntry(shown)!.key);
        const dropped = dropHidden(dropContinuing(continuing));
        assert.equal(dropped.entries.length, 0);
    });

    it("clear empties the stack but keeps the key counter", () => {
        const stack = prewarm(reveal(EMPTY_STACK, TASK_A));
        const cleared = clear(stack);
        assert.equal(cleared.entries.length, 0);
        assert.equal(cleared.nextId, stack.nextId);
        assert.equal(clear(cleared), cleared);
        const again = prewarm(cleared);
        assert.ok(!stack.entries.some((entry) => entry.key === again.entries[0]!.key));
    });
});
