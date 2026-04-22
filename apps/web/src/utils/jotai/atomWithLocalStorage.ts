import { atom } from 'jotai';

/**
 * Creates a write-through atom that persists to localStorage.
 * Reads initial value from localStorage on creation, writes on every update.
 */
export function atomWithLocalStorage<T>(key: string, fallback: T) {
    const stored = localStorage.getItem(key);
    const initial: T = stored ? JSON.parse(stored) : fallback;
    const baseAtom = atom(initial);
    baseAtom.debugLabel = `${key}:base`;

    const persistentAtom = atom(
        (get) => get(baseAtom),
        (_get, set, update: T | ((prev: T) => T)) => {
            set(baseAtom, update);
            // Re-read after set to get the resolved value
            const resolved = typeof update === 'function'
                ? (update as (prev: T) => T)(_get(baseAtom))
                : update;
            localStorage.setItem(key, JSON.stringify(resolved));
        },
    );
    persistentAtom.debugLabel = `${key}:persistent`;

    return persistentAtom;
}
