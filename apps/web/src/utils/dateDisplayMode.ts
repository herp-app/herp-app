import { atom, useAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { useCallback, useState } from "react";

/** How a date renders: the exact timestamp or "5 minutes ago". */
export type DateDisplayMode = "absolute" | "relative";

const STORAGE_PREFIX = "herp.dateDisplayMode.";

function readStored(storageKey: string): DateDisplayMode | undefined {
    try {
        const value = window.localStorage.getItem(STORAGE_PREFIX + storageKey);
        return value === "absolute" || value === "relative" ? value : undefined;
    } catch {
        return undefined; // no storage available (private window, blocked site data)
    }
}

function writeStored(storageKey: string, mode: DateDisplayMode): void {
    try {
        window.localStorage.setItem(STORAGE_PREFIX + storageKey, mode);
    } catch {
        // storage unavailable — the choice still holds for this page
    }
}

/** One persisted mode per storage key, shared by every instance on the page that uses the key. */
const storedModeAtoms = atomFamily((storageKey: string) => {
    const base = atom<DateDisplayMode | undefined>(readStored(storageKey));
    return atom(
        (get) => get(base),
        (_get, set, mode: DateDisplayMode) => {
            set(base, mode);
            writeStored(storageKey, mode);
        },
    );
});

/**
 * The display mode of a date, toggled by the user and remembered per `storageKey` in
 * localStorage — a display widget keys by its widget hid, a timeline by its own hid — so
 * switching one place never changes another. Without a key the choice lives only in the
 * component instance.
 */
export function useDateDisplayMode(storageKey: string | undefined, defaultMode: DateDisplayMode = "absolute") {
    const [stored, setStored] = useAtom(storedModeAtoms(storageKey ?? ""));
    const [local, setLocal] = useState<DateDisplayMode | undefined>(undefined);
    const mode: DateDisplayMode = (storageKey ? stored : local) ?? defaultMode;

    const setMode = useCallback((next: DateDisplayMode) => {
        if (storageKey) setStored(next);
        else setLocal(next);
    }, [storageKey, setStored]);

    const toggle = useCallback(() => {
        setMode(mode === "absolute" ? "relative" : "absolute");
    }, [mode, setMode]);

    return { mode, setMode, toggle };
}
