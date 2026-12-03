import { atom } from "jotai";

/**
 * @file Keeps a running turn alive after its chat was unmounted (the palette panel went back to the
 * search). A turn acts as the user with a token of 120 seconds, and only a request of the turn's
 * reader brings a fresh one. The panel reads its turn while it is mounted, also while the palette is
 * closed; when it is unmounted it hands the turn to the keeper with a read function, which goes on
 * reading until the turn ends (the panel's read writes what it reads into the tab's storage). When
 * the panel comes back it takes the turn back and reads it itself. The keeper knows nothing of
 * the transport: it gets a read function and a signal to stop it. One keeper serves the whole page,
 * held in a jotai atom, so it outlives every chat.
 */

export interface ITurnKeeper {
    /** Reads the turn until `read` ends. Does nothing for a turn it reads already. */
    keep(turnId: string, read: (signal: AbortSignal) => Promise<unknown>): void;
    /** Stops reading the turn, because a chat reads it again. */
    release(turnId: string): void;
    /** Whether the keeper reads the turn. */
    keeps(turnId: string): boolean;
}

export function createTurnKeeper(): ITurnKeeper {
    /** The turns being read, each with what stops its reading. */
    const kept = new Map<string, AbortController>();

    return {
        keep: (turnId, read) => {
            if (kept.has(turnId)) return;
            const controller = new AbortController();
            kept.set(turnId, controller);
            const forget = () => {
                // A turn given again in the meantime has its own entry, which stays.
                if (kept.get(turnId) === controller) kept.delete(turnId);
            };
            // The read may throw at once or fail later; either way the keeper only forgets the turn.
            try {
                void read(controller.signal).then(forget, forget);
            } catch {
                forget();
            }
        },

        release: (turnId) => {
            kept.get(turnId)?.abort();
            kept.delete(turnId);
        },

        keeps: (turnId) => kept.has(turnId),
    };
}

/** The page's keeper: the same one in every jotai store, so each chat finds the turns another left. */
export const turnKeeperAtom = atom<ITurnKeeper>(createTurnKeeper());
