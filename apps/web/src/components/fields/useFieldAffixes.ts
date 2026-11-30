import type { IValues } from "herp-types";
import { useContext, useMemo } from "react";
import { atom, useAtomValue } from "jotai";
import { parse } from "herp-expressions";
import useDataContextResolver from "../../app/dataContext/useDataContextResolver";
import { DataContextChainContext, dataContextInstancesAtom, mergeChainData } from "../../app/dataContext/DataContext";

/**
 * @file useFieldAffixes gives the prefix and suffix of a field as text. Both are field options and
 * may hold context pills, e.g. `{{context(contentValues:/article/code)}}` shows the code of the
 * referenced article. The pills are resolved against the merged data context, so the same pill
 * shows the record in a display and the live values in a form (contentValues is served from
 * formValues there). Every input and display widget that shows a prefix or suffix uses this hook.
 * A pill that waits for its value gives an empty affix and sets `loading`, so a widget that writes
 * the affix into a value (the machine name) can wait for it.
 */

/** The part of a field this hook reads. */
interface IFieldWithAffixes {
    options?: { prefix?: unknown; suffix?: unknown };
}

export interface IFieldAffixes {
    /** The prefix as text, undefined when there is none or it resolved to nothing. */
    prefix?: string;
    /** The suffix as text, undefined when there is none or it resolved to nothing. */
    suffix?: string;
    /** True while a pill of an affix still waits for its value: no scope publishes its context key
     *  yet (a form publishes its values after its fields mounted), a record it follows is not loaded
     *  yet, or its context value is not there (the pill would show the picker's "Could not resolve"
     *  placeholder). A widget that writes the affix into a value waits for it. */
    loading: boolean;
}

/** True for a text with a pill in it: only such a text needs the resolver. */
function hasPill(text: string | undefined): text is string {
    return !!text && text.includes("{{");
}

/** The text of an option, when it is one. */
function optionText(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

/** True when the prefix or the suffix of `field` holds a context pill. A host that renders the
 *  field outside a record scope (a table row) gives it a scope of its own only then. */
export function hasPillAffix(field: IFieldWithAffixes | undefined | null): boolean {
    return hasPill(optionText(field?.options?.prefix)) || hasPill(optionText(field?.options?.suffix));
}

/** A resolved pill value as text. A single pill can give a number, a list or a record. */
function toAffixText(value: unknown): string {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (Array.isArray(value)) return value.map(toAffixText).filter((text) => text !== "").join(", ");
    return "";
}

interface IAffixText {
    text?: string;
    loading: boolean;
}

const NO_AFFIX: IAffixText = { loading: false };

/** The context keys the pills of `text` read. */
function contextKeysOf(text: string | undefined): string[] {
    if (!hasPill(text)) return [];
    const keys = new Set<string>();
    for (const expression of parse(text)) {
        if (expression.type === "context") keys.add(expression.contextKey);
    }
    return [...keys];
}

/** True while a context key the pills of `text` read is published by no scope of the chain
 *  (aliases count). Re-renders only when that answer changes. */
function useWaitsForContextKeys(text: string | undefined): boolean {
    const chain = useContext(DataContextChainContext);
    const waitsAtom = useMemo(() => {
        const keys = contextKeysOf(text);
        return atom((get) => {
            if (keys.length === 0) return false;
            const data = mergeChainData(chain, get(dataContextInstancesAtom));
            return keys.some((key) => !(key in data));
        });
    }, [chain, text]);
    return useAtomValue(waitsAtom);
}

/**
 * One affix as text. Plain text comes back as it is and does no resolving work. A text with a pill
 * is resolved on its own, so an `error:` pill in one affix never empties the other one.
 */
function useAffixText(text: string | undefined): IAffixText {
    const pill = hasPill(text);
    const template = useMemo(
        () => (pill ? ({ _hid: "", affix: text } as unknown as IValues) : undefined),
        [pill, text],
    );
    const { resolved, error, fallbackPaths, unresolved, missingReferences } = useDataContextResolver(template);
    const waitsForKey = useWaitsForContextKeys(text);

    return useMemo((): IAffixText => {
        if (!pill) return text ? { text, loading: false } : NO_AFFIX;
        // An `error:` pill without a value: the author wants no text, so it is empty, and done.
        if (error) return waitsForKey ? { loading: true } : NO_AFFIX;
        if (!resolved) return waitsForKey ? { loading: true } : NO_AFFIX;
        const isLeaf = (path: readonly unknown[]) => path.length === 1 && path[0] === "affix";
        // A pill that waits for a record shows nothing until the record is there.
        const waitsForRecord = (missingReferences?.length ?? 0) > 0 && !!fallbackPaths?.some(isLeaf);
        // The picker's "Could not resolve" placeholder is no value (see unresolvedContext), so the
        // affix stays empty until the value is there. An explicit default value still shows.
        const waitsForValue = !!unresolved?.some((entry) => isLeaf(entry.path));
        if (waitsForRecord || waitsForValue) return { loading: true };
        // A key no scope publishes yet gives the pill's default value: shown, but it may change.
        const value = toAffixText((resolved as unknown as { affix?: unknown }).affix);
        return { ...(value ? { text: value } : {}), loading: waitsForKey };
    }, [pill, text, resolved, error, fallbackPaths, unresolved, missingReferences, waitsForKey]);
}

/**
 * The prefix and suffix of `field` as text, with their context pills resolved. Plain text comes
 * back as it is and does no resolving work. Each affix with a pill is resolved on its own. A pill
 * without a value shows its default value, but never the picker's "Could not resolve" placeholder.
 * While a record the pill follows is still loading, and when an `error:` pill finds no value, the
 * affix with the pill is empty: a widget never shows a placeholder or throws. The result is
 * stable while the texts stay the same.
 */
export default function useFieldAffixes(field: IFieldWithAffixes | undefined | null): IFieldAffixes {
    const prefix = useAffixText(optionText(field?.options?.prefix));
    const suffix = useAffixText(optionText(field?.options?.suffix));
    return useMemo(() => ({
        prefix: prefix.text,
        suffix: suffix.text,
        loading: prefix.loading || suffix.loading,
    }), [prefix, suffix]);
}
