/**
 * @file A bounded set of recent ids, oldest out first. The shell keeps two of them per home session:
 * the jobs this phone fired (a card's trigger or a page's `jobFired`), which decide whether a
 * `triggerDevice` task opens here, and the tasks it already showed, so the job watcher and the
 * task events never open the same task twice. Pure module.
 */

/** Jobs fired on this phone that are remembered (the web tab keeps the same number). */
export const FIRED_JOBS_CAPACITY = 20;
/** Tasks already shown that are remembered. */
export const HANDLED_TASKS_CAPACITY = 200;

export interface IIdRing {
    /** Remembers an id; an id already held moves to the newest end. Empty ids are ignored. */
    add(id: string): void;
    has(id: string): boolean;
    /** Oldest first. */
    values(): string[];
}

export function createIdRing(capacity: number): IIdRing {
    const limit = Math.max(1, Math.floor(capacity));
    // A Set keeps insertion order: the first entry is the oldest.
    const ids = new Set<string>();
    return {
        add(id) {
            if (id.length === 0) return;
            ids.delete(id);
            ids.add(id);
            while (ids.size > limit) {
                const oldest = ids.values().next();
                if (oldest.done) break;
                ids.delete(oldest.value);
            }
        },
        has: (id) => ids.has(id),
        values: () => [...ids],
    };
}
