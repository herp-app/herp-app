import type { PullNoteKey } from './pullDecision.js';

/**
 * @file What the core remembers between two looks for pending updates. The logic that uses it is
 * in `pendingUpdates.ts`. AppService holds one instance, so the state lives as long as the list of
 * apps.
 */

export default class PendingUpdatesState {
    /**
     * The last answer to "which apps have an update waiting", kept for a short time. The app list
     * asks often, and each answer reads an image manifest from the docker host per app.
     */
    public cache?: { at: number; updates: Array<{ appHid: string; version: string }> };

    /**
     * Counts up each time the answer is dropped. A read that started before must not put its old
     * answer back into the cache over a newer one.
     */
    public generation = 0;

    /**
     * What the hourly sweep last reported per registry (`registry:<host>`) or image
     * (`image:<ref>`). A problem that stays is logged once when it starts, not every hour.
     */
    public readonly sweepNotes: Map<string, PullNoteKey> = new Map();

    /** Drops the cached answer, and outdates every read that is already running. */
    public forget(): void {
        this.generation += 1;
        this.cache = undefined;
    }
}
