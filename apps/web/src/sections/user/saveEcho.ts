/**
 * @file The save echo guard of the form page. A save of the open form comes back as an update event
 * of its record. The event names neither who wrote nor what, so the form tells by order: the first
 * update within a short window after its own save is the echo, every further one in that window is a
 * write that followed the save (a workflow the save started). An update without a save of this form
 * is a write of somebody else.
 */

/** How long after a save an update event still counts as belonging to it. */
export const SAVE_ECHO_WINDOW_MS = 5000;

/** What an update event of the open record is, seen from the form. */
export type SaveEcho = "own" | "followUp" | "none";

export interface SaveEchoGuard {
    /** The form saves now: call it before the request, so the echo arrives inside the window. */
    saved(): void;
    /** Classifies the update event that just arrived. */
    take(): SaveEcho;
}

export function createSaveEchoGuard(windowMs: number = SAVE_ECHO_WINDOW_MS, now: () => number = Date.now): SaveEchoGuard {
    // No save is open at the start.
    let until = Number.NEGATIVE_INFINITY;
    let echoSeen = false;
    return {
        saved: () => {
            until = now() + windowMs;
            echoSeen = false;
        },
        take: () => {
            if (now() >= until) return "none";
            if (echoSeen) return "followUp";
            echoSeen = true;
            return "own";
        },
    };
}
