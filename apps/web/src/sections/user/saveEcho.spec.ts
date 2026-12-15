import { describe, expect, it } from "vitest";
import { SAVE_ECHO_WINDOW_MS, createSaveEchoGuard } from "./saveEcho";

/**
 * @file Specs of the save echo guard of the form page: which update event of the open record is the
 * echo of the form's own save, which one a later write that followed it (a workflow the save
 * started), and which one has nothing to do with a save of this form.
 */

function clock(start = 1_000) {
    let time = start;
    return { now: () => time, pass: (ms: number) => { time += ms; } };
}

describe("createSaveEchoGuard", () => {
    it("takes an update without a save of this form as a write of somebody else", () => {
        const guard = createSaveEchoGuard(SAVE_ECHO_WINDOW_MS, clock().now);
        expect(guard.take()).toBe("none");
    });

    it("takes the first update after a save as the form's own echo", () => {
        const time = clock();
        const guard = createSaveEchoGuard(SAVE_ECHO_WINDOW_MS, time.now);
        guard.saved();
        time.pass(40);
        expect(guard.take()).toBe("own");
    });

    it("takes every further update in the window as a write that followed the save, like a workflow's", () => {
        const time = clock();
        const guard = createSaveEchoGuard(SAVE_ECHO_WINDOW_MS, time.now);
        guard.saved();
        time.pass(40);
        expect(guard.take()).toBe("own");
        time.pass(300);
        expect(guard.take()).toBe("followUp");
        time.pass(900);
        expect(guard.take()).toBe("followUp");
    });

    it("forgets the save when the window is over, also when no echo came", () => {
        const time = clock();
        const guard = createSaveEchoGuard(SAVE_ECHO_WINDOW_MS, time.now);
        guard.saved();
        time.pass(SAVE_ECHO_WINDOW_MS);
        expect(guard.take()).toBe("none");
    });

    it("starts over with every save", () => {
        const time = clock();
        const guard = createSaveEchoGuard(SAVE_ECHO_WINDOW_MS, time.now);
        guard.saved();
        expect(guard.take()).toBe("own");
        time.pass(1_000);
        guard.saved();
        expect(guard.take()).toBe("own");
        expect(guard.take()).toBe("followUp");
    });
});
