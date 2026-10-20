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
    pageShowsEarlierTask,
    pop,
    prewarm,
    reveal,
    showNative,
    topEntry,
    visibleEntries,
    type INativeEntry,
    type IWebStack,
} from "./webStack";

/**
 * @file Tests for the webStack state functions: prewarm/reveal, task chains, navigate and the depth
 * cap, pop, dropContinuing and clear; native entries (the code scanner): the prewarmed page kept for
 * the form, the in-place swap of a following scan, and the hand-over to the page; and whether the
 * bottom page shows an earlier task of the run that the job has moved past.
 */

const TASK_A: MobileScreen = { kind: "task", taskHid: "WorkflowTask.aaaaaaaaaaaaaaaaaaaaaaaa" };
const TASK_B: MobileScreen = { kind: "task", taskHid: "WorkflowTask.bbbbbbbbbbbbbbbbbbbbbbbb" };
const SCAN: INativeEntry = { view: { kind: "scanner", presentation: { renderer: "scanner", field: "code", options: {} } }, title: "Scan" };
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

    it("shows a native task over the prewarmed page, which stays hidden for the form", () => {
        const stack = prewarm(showNative(prewarm(EMPTY_STACK), TASK_A, SCAN));
        assert.deepEqual(keys(stack), ["web-2:v", "web-1:h"]);
        assert.equal(topEntry(stack)?.native, SCAN);
        assert.ok(hasActivePage(stack));
        // "Type code": the prewarmed page takes the task, the native view goes.
        const page = reveal(stack, TASK_A);
        assert.deepEqual(keys(page), ["web-1:v"]);
        assert.equal(topEntry(page)?.native, undefined);
        assert.deepEqual(topEntry(page)?.screen, TASK_A);
    });

    it("lets a following scan task take the continuing scanner over with its key", () => {
        let stack = prewarm(showNative(EMPTY_STACK, TASK_A, SCAN));
        const key = topEntry(stack)!.key;
        stack = markContinuing(stack, key);
        assert.ok(!hasActivePage(stack));
        const next = prewarm(showNative(stack, TASK_B, { ...SCAN, title: "Next" }));
        assert.equal(topEntry(next)?.key, key);
        assert.deepEqual(topEntry(next)?.screen, TASK_B);
        assert.equal(topEntry(next)?.continuing, false);
        assert.equal(topEntry(next)?.native?.title, "Next");
        assert.equal(visibleEntries(next).length, 1);
        assert.ok(hiddenEntry(next));
    });

    it("replaces pages with a native task, and a native task with the next page", () => {
        const page = prewarm(reveal(EMPTY_STACK, TASK_A));
        const scan = showNative(markContinuing(page, topEntry(page)!.key), TASK_B, SCAN);
        assert.equal(visibleEntries(scan).length, 1);
        assert.equal(topEntry(scan)?.native, SCAN);
        const after = reveal(markContinuing(scan, topEntry(scan)!.key), TASK_A);
        assert.equal(visibleEntries(after).length, 1);
        assert.equal(topEntry(after)?.native, undefined);
    });

    it("never navigates from a native task; pop and clear close it", () => {
        const stack = prewarm(showNative(EMPTY_STACK, TASK_A, SCAN));
        const key = topEntry(stack)!.key;
        assert.equal(navigate(stack, key, DISPLAY_1), stack);
        assert.equal(visibleEntries(pop(stack, key)).length, 0);
        assert.equal(clear(stack).entries.length, 0);
    });
});

describe("pageShowsEarlierTask", () => {
    const taskA = TASK_A.kind === "task" ? TASK_A.taskHid : "";
    const taskB = TASK_B.kind === "task" ? TASK_B.taskHid : "";

    it("is true when the bottom page shows the run's previous task and the job waits on another", () => {
        const stack = reveal(prewarm(EMPTY_STACK), TASK_A);
        assert.equal(pageShowsEarlierTask(stack, taskA, taskB), true);
    });

    it("stays true with a display opened on top of that task", () => {
        const withTask = reveal(prewarm(EMPTY_STACK), TASK_A);
        const bottom = visibleEntries(withTask)[0];
        const stack = navigate(withTask, bottom.key, DISPLAY_1);
        assert.equal(pageShowsEarlierTask(stack, taskA, taskB), true);
    });

    it("is true for a native scanner view of the previous task", () => {
        const stack = showNative(prewarm(EMPTY_STACK), TASK_A, SCAN);
        assert.equal(pageShowsEarlierTask(stack, taskA, taskB), true);
    });

    it("is false for the same task, an unknown run task, or a page that is not the run's task", () => {
        const stack = reveal(prewarm(EMPTY_STACK), TASK_A);
        assert.equal(pageShowsEarlierTask(stack, taskA, taskA), false);
        assert.equal(pageShowsEarlierTask(stack, undefined, taskB), false);
        assert.equal(pageShowsEarlierTask(reveal(prewarm(EMPTY_STACK), DISPLAY_1), taskA, taskB), false);
        assert.equal(pageShowsEarlierTask(reveal(prewarm(EMPTY_STACK), TASK_B), taskA, taskB), false);
        assert.equal(pageShowsEarlierTask(EMPTY_STACK, taskA, taskB), false);
    });
});
