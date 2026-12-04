/**
 * @file The rows "Continue: …" of the search palette, kept for the browser tab: a panel of an app's
 * palette entry leaves a short label (`setResume` of `PalettePanelProps`), keyed by the entry's id,
 * in the tab's sessionStorage. The palette lists one row per label while its search is empty, so a
 * reload keeps them and closing the tab forgets them. A label is trimmed and cut to 120 characters;
 * a broken stored value reads as none, and a blocked storage never throws.
 */

/** The slice of sessionStorage the rows need. */
export interface IResumeStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

/** The key of the labels in the tab's storage. */
export const RESUME_KEY = "herp.palette.resume";

/** The longest label kept. */
const MAX_LABEL = 120;

/** The tab's sessionStorage, or nothing where the browser blocks it. */
function tabStorage(): IResumeStorage | undefined {
    try {
        return window.sessionStorage;
    } catch {
        return undefined;
    }
}

/** The labels of the tab, by palette entry id. */
export function readResumes(storage: IResumeStorage | undefined = tabStorage()): Record<string, string> {
    try {
        const stored: unknown = JSON.parse(storage?.getItem(RESUME_KEY) ?? "{}");
        if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
            return {};
        }
        return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""));
    } catch {
        return {};
    }
}

/** Sets the label of a palette entry for the tab; null or an empty label removes it. */
export function writeResume(entryId: string, label: string | null, storage: IResumeStorage | undefined = tabStorage()): void {
    const resumes = readResumes(storage);
    const text = (label ?? "").trim().slice(0, MAX_LABEL);
    if (text) {
        resumes[entryId] = text;
    } else {
        delete resumes[entryId];
    }
    try {
        if (Object.keys(resumes).length === 0) {
            storage?.removeItem(RESUME_KEY);
        } else {
            storage?.setItem(RESUME_KEY, JSON.stringify(resumes));
        }
    } catch {
        // A blocked storage: the palette lists no row.
    }
}
