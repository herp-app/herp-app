import type { FieldPath, IDataContextState, IValues } from "herp-types";
import { compact, isEqual } from "lodash";
import { useContext, useEffect, useMemo, useRef } from "react";
import { isOfType } from "../../utils/helper";
import { DataContextChainContext, dataContextInstancesAtom, useDataContext } from "./DataContext";
import Path from "path-browserify";
import { resolveDetailed as resolveTemplateDetailed } from "herp-expressions";
import type { ResolverContext } from "herp-expressions";
import { resolveContextValue, type ContextData } from "herp-context";
import { getTranslations, reportMissingTranslationKey } from "../../components/translation/Translation";
import { atom, useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";

export interface IResolveContextResult {
    resolved: IValues;
    usedFallback?: boolean;
    /** Leaf paths (inside `resolveValues`) whose template fell back to its
     *  `defaultValue:` — lets a caller treat "could not resolve" per leaf,
     *  e.g. drop that one filter condition instead of blocking the list. */
    fallbackPaths?: FieldPath[];
}

export function resolveContextDetailed(resolveValues: IValues, context: IDataContextState, currentPosition?: FieldPath): IResolveContextResult {
    let usedFallback: boolean | undefined;
    const fallbackPaths: FieldPath[] = [];

    const resolverContext: ResolverContext = {
        // Feed the loaded translation strings so `translate` pills resolve
        // their text (and replacer/plural) against the current language.
        translations: getTranslations(),
        // Report a `translate`/`t` source string with no translation to the
        // untranslated store — same collection as the frontend `t()`/`<T>`.
        onMissingKey: reportMissingTranslationKey,
        resolvePath(contextKey: string, path: string): unknown {
            // Relative path → resolve against the current field position first.
            if (path.startsWith(".")) {
                path = Path.join(...(currentPosition ? currentPosition : ["/"]), path);
            }
            // One shared lookup across FE designer/runtime + backend.
            const gotten = resolveContextValue(context.data as ContextData, contextKey, path);
            // FE presentation extras: drop an empty array, compact a sparse one.
            if (Array.isArray(gotten) && gotten.length === 0) {
                return undefined;
            }
            if (Array.isArray(gotten)) {
                return compact(gotten);
            }
            return gotten;
        },
    };

    const runner = (value: unknown, fieldPath?: FieldPath): unknown => {
        const path = fieldPath ? fieldPath : [];

        // Multiple values
        if (Array.isArray(value)) {
            let output: Array<unknown> = [];
            for (const key in value) {
                output.push(runner(value[key], [...path, key]));
            };
            return output;
        }

        // Subdocument
        if (isOfType<IValues>(value, (val => typeof val === "object"))) {
            let output: Omit<IValues, "_hid"> = {};
            for (const [key, item] of Object.entries(value)) {
                output[key] = runner(item, [...path, key]);
            }

            return output;
        }

        // String Value to resolve
        if (typeof value === "string") {
            const result = resolveTemplateDetailed(value, resolverContext);
            if (result.usedFallback) {
                usedFallback = true;
                fallbackPaths.push(path);
            }
            return result.value;
        }

        // Normal single value
        return value;
    };

    return { resolved: runner(resolveValues) as IValues, usedFallback, fallbackPaths };
}

export function resolveContext(resolveValues: IValues, context: IDataContextState, currentPosition?: FieldPath): IValues {
    return resolveContextDetailed(resolveValues, context, currentPosition).resolved;
}

interface IResolverResult<T extends IValues> {
    resolved: T | undefined,
    error: string | undefined,
    usedFallback?: boolean,
    fallbackPaths?: FieldPath[],
}

interface IResolveOptions {
    onChange?: (resolved: IValues | undefined) => void,
    currentPosition?: FieldPath,
}

/**
 * Deep-equal stable reference hook — returns the previous reference if the value is deep-equal.
 * Prevents cascading invalidation when callers pass inline-constructed objects.
 */
function useStable<T>(value: T): T {
    const ref = useRef(value);
    if (!isEqual(ref.current, value)) {
        ref.current = value;
    }
    return ref.current;
}

export default function useDataContextResolver<T extends IValues = IValues>(resolve: IValues | undefined, options?: IResolveOptions): IResolverResult<T> {
    const chain = useContext(DataContextChainContext);

    // Stabilize resolve / currentPosition via deep-equal refs — callers often pass
    // inline JSON.parse() results which create a new reference on every render.
    const stableResolve = useStable(resolve);
    const stablePosition = useStable(options?.currentPosition);

    // Derived atom that walks the chain, resolves the template, and returns
    // { resolved, error }. selectAtom's deep-equal equalityFn ensures consumers
    // only re-render when the resolved output actually changes — not on every
    // unrelated change within the DataContext scope.
    const resolvedAtom = useMemo(() => {
        if (!stableResolve) {
            const empty = atom<IResolverResult<T>>({ resolved: undefined, error: undefined });
            return empty;
        }
        return selectAtom(
            dataContextInstancesAtom,
            (instances): IResolverResult<T> => {
                // Resolve against the MERGED chain (outermost → innermost, inner
                // wins) so a single template can reference keys from different
                // scopes — e.g. `currentUser` (root) alongside `contentId` /
                // `contentValues` (an inner form/display scope).
                let data: IDataContextState["data"] = {};
                let hasInstance = false;
                for (let i = chain.length - 1; i >= 0; i--) {
                    const instance = instances[chain[i]];
                    if (!instance) continue;
                    hasInstance = true;
                    data = { ...data, ...instance.data };
                }
                if (!hasInstance) return { resolved: undefined, error: undefined };
                const merged: IDataContextState = { _hid: "", owner: {} as IDataContextState["owner"], root: false, data };
                try {
                    const out = resolveContextDetailed(stableResolve, merged, stablePosition);
                    return { resolved: out.resolved as T, error: undefined, usedFallback: out.usedFallback, fallbackPaths: out.fallbackPaths };
                } catch (e: any) {
                    return { resolved: undefined, error: e.message };
                }
            },
            isEqual,
        );
    }, [chain, stableResolve, stablePosition]);

    const output = useAtomValue(resolvedAtom);

    // Fire onChange when resolved actually changes.
    const onChangeRef = useRef(options?.onChange);
    onChangeRef.current = options?.onChange;
    const prevResolvedRef = useRef<T | undefined>(undefined);
    useEffect(() => {
        if (output.resolved && !isEqual(prevResolvedRef.current, output.resolved)) {
            prevResolvedRef.current = output.resolved;
            onChangeRef.current?.(output.resolved);
        }
    }, [output.resolved]);

    return output;
}

// Re-export for callers that still want full context access
export { useDataContext };
