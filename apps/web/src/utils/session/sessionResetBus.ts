/**
 * Decouples "the session ended" from "the app rebuilds its state".
 *
 * The teardown is triggered from a jotai writer (logout), while the rebuild —
 * swapping in a fresh jotai store — has to happen in React, above every consumer.
 * A tiny listener bus bridges the two without an import cycle.
 */
export interface SessionResetOptions {
    /** Drop the persisted UI state (personas, tabs, views) as well. False when the
     *  same user is expected to sign back in, e.g. after a session expiry. */
    clearPersistedState: boolean;
}

type SessionResetListener = (options: SessionResetOptions) => void;

let listeners: SessionResetListener[] = [];

/** Subscribe to session resets. Returns the unsubscribe handle. */
export function onSessionReset(listener: SessionResetListener): () => void {
    listeners.push(listener);
    return () => {
        listeners = listeners.filter(l => l !== listener);
    };
}

export function requestSessionReset(options: SessionResetOptions): void {
    for (const listener of [...listeners]) {
        listener(options);
    }
}
