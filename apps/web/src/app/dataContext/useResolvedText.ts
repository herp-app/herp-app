import type { IValues } from "herp-types";
import { hasExpressions } from "herp-expressions";
import { useMemo } from "react";
import useDataContextResolver from "./useDataContextResolver";

/**
 * @file useResolvedText resolves one text with context pills against the data context, e.g. the
 * prefix of a field (`{{context(contentValues:/article/code)}}`) or the body of a layout text.
 * Plain text comes back as it is and does no resolving work. A pill that waits for its value gives
 * no text and sets `loading`: a key no scope publishes yet, a record the pill follows that is not
 * loaded yet, or the picker's "Could not resolve" placeholder. A record that cannot be loaded (403,
 * 404) ends the waiting: the pill shows its default value, the placeholder shows nothing. An
 * `error:` pill without a value gives no text and never throws.
 */

export interface IResolvedText {
    /** The text with its pills resolved. Undefined when there is none, it resolved to nothing, or a
     *  pill still waits for its value. */
    text?: string;
    /** True while a pill still waits for its value. A caller that writes the text into a value
     *  (the machine name) waits for it. */
    loading: boolean;
}

const NO_TEXT: IResolvedText = { loading: false };
const WAITING: IResolvedText = { loading: true };

/** The key the text has inside the values the resolver walks. */
const LEAF = "text";

/** A resolved pill value as text. A single pill can give a number, a list or a record. */
function toText(value: unknown): string {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (Array.isArray(value)) return value.map(toText).filter((text) => text !== "").join(", ");
    return "";
}

/** True for the leaf of the text inside the resolved values. */
function isLeaf(path: readonly unknown[]): boolean {
    return path.length === 1 && path[0] === LEAF;
}

/** The text of `text` with its context pills resolved (see the file comment). The result is stable
 *  while the resolved text stays the same. */
export default function useResolvedText(text: string | undefined): IResolvedText {
    const pill = !!text && hasExpressions(text);
    const values = useMemo(
        () => (pill ? ({ _hid: "", [LEAF]: text } as unknown as IValues) : undefined),
        [pill, text],
    );
    const { resolved, error, fallbackPaths, unresolved, missingReferences, failedReferences, unpublishedKeys } = useDataContextResolver(values);
    const waitsForKey = (unpublishedKeys?.length ?? 0) > 0;
    // Records that will still come. A failed one will not, so the text does not wait for it.
    const loadingReferences = (missingReferences?.length ?? 0) - (failedReferences?.length ?? 0);

    return useMemo((): IResolvedText => {
        if (!pill) return text ? { text, loading: false } : NO_TEXT;
        // An `error:` pill without a value: the author wants no text. It still waits for a key or a
        // record that may come.
        if (error) return waitsForKey || loadingReferences > 0 ? WAITING : NO_TEXT;
        // No scope at all: every key waits.
        if (!resolved) return WAITING;
        // A pill that waits for a record shows nothing until the record is there.
        if (loadingReferences > 0 && !!fallbackPaths?.some(isLeaf)) return WAITING;
        // The picker's "Could not resolve" placeholder is no value. An explicit default still shows.
        // When every record it waited for failed, nothing will come: no text, and done.
        if (unresolved?.some((entry) => isLeaf(entry.path))) {
            const recordsFailed = (missingReferences?.length ?? 0) > 0 && loadingReferences === 0;
            return recordsFailed && !waitsForKey ? NO_TEXT : WAITING;
        }
        // A key no scope publishes yet gives the pill's default value: shown, but it may change.
        const value = toText((resolved as unknown as Record<string, unknown>)[LEAF]);
        return { ...(value ? { text: value } : {}), loading: waitsForKey };
    }, [pill, text, resolved, error, fallbackPaths, unresolved, missingReferences, loadingReferences, waitsForKey]);
}
