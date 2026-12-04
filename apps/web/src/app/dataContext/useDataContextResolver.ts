import type { FieldPath, IDataContextState, IValues } from "herp-types";
import { compact, isEqual } from "lodash";
import { useContext, useEffect, useMemo, useRef } from "react";
import { isOfType } from "../../utils/helper";
import { DataContextChainContext, dataContextInstancesAtom, mergeChainData, useDataContext } from "./DataContext";
import Path from "path-browserify";
import { parse, resolveDetailed as resolveTemplateDetailed } from "herp-expressions";
import type { ResolverContext } from "herp-expressions";
import { resolveContextValueDetailed, type ContextData } from "herp-context";
import { getTranslations, reportMissingTranslationKey } from "../../components/translation/Translation";
import { atom, useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { unresolvedExpressionsOf, type IUnresolvedContextExpression } from "./unresolvedContext";
import { referenceCacheAtom, withReferenceCache } from "./referenceCache";
import useReferenceLoader from "./useReferenceLoader";

/**
 * @file Resolves herp-expression templates against the merged data-context chain: the pure
 * `resolveContextDetailed` and the `useDataContextResolver` hook, which also reports the context
 * expressions that found no value, so request-sending callers can wait for them, and the `error:`
 * pills whose fallback fired, so a caller can tell a context key nobody publishes from an empty one.
 * A path that follows a hid reads the record from the reference cache, and the hook loads the
 * records it misses (useReferenceLoader), so such an expression waits and then resolves. The hook
 * also keeps watching the records it read, so a save or a refetch of one reaches the expression,
 * and names the records it could not load (`failedReferences`).
 * The chain is merged with the context aliases of each scope (mergeChainData), so in a form
 * `contentValues` resolves to the live form values. The result also names the context keys a pill
 * reads that no scope publishes yet, so a caller can tell "not there yet" from "empty".
 */

export interface IResolveContextResult {
    resolved: IValues;
    usedFallback?: boolean;
    /** Leaf paths (inside `resolveValues`) whose template fell back to its
     *  `defaultValue:` — lets a caller treat "could not resolve" per leaf,
     *  e.g. drop that one filter condition instead of blocking the list. */
    fallbackPaths?: FieldPath[];
    /** The context expressions that found no value and fell back to the pill's
     *  diagnostic placeholder. Their leaves carry that text: fine to display,
     *  never a value — a request built from them must wait (useContextRequestGate). */
    unresolved: IUnresolvedContextExpression[];
    /** The hids a context path had to follow but the reference cache does not hold (each once).
     *  Absent when there are none. useDataContextResolver loads them. */
    missingReferences?: string[];
    /** The hids whose cached record a context path read (each once). Absent when there are none.
     *  useDataContextResolver keeps them fresh. */
    followedReferences?: string[];
    /** The context keys a pill read that no scope publishes (each once), e.g. `formValues` before
     *  the form published its values. Absent when there are none. */
    unpublishedKeys?: string[];
}

/** What resolveContextDetailed throws when an `error:` pill found no value: the pill's message
 *  (the author's hint) and the context expression(s) whose error fallback fired. */
export class ContextExpressionError extends Error {
    readonly expressions: IUnresolvedContextExpression[];
    /** The hids missed so far (see IResolveContextResult.missingReferences). */
    readonly missingReferences?: string[];
    /** The hids read so far (see IResolveContextResult.followedReferences). */
    readonly followedReferences?: string[];
    /** The unpublished keys read so far (see IResolveContextResult.unpublishedKeys). */
    readonly unpublishedKeys?: string[];

    constructor(message: string, expressions: IUnresolvedContextExpression[], missingReferences?: string[], followedReferences?: string[], unpublishedKeys?: string[]) {
        super(message);
        this.name = "ContextExpressionError";
        this.expressions = expressions;
        if (missingReferences && missingReferences.length > 0) this.missingReferences = missingReferences;
        if (followedReferences && followedReferences.length > 0) this.followedReferences = followedReferences;
        if (unpublishedKeys && unpublishedKeys.length > 0) this.unpublishedKeys = unpublishedKeys;
    }
}

/** The context expressions of `template` whose `error:` fallback fired: their lookup found nothing
 *  (`missed`, as for unresolvedExpressionsOf). Resolving stops at the first one, so it is one. */
function errorExpressionsOf(template: string, missed: ReadonlySet<string>, path: FieldPath): IUnresolvedContextExpression[] {
    const out: IUnresolvedContextExpression[] = [];
    for (const expression of parse(template)) {
        if (expression.type !== "context" || !expression.fallback.startsWith("error:")) continue;
        if (!missed.has(`${expression.contextKey}:${expression.path}`)) continue;
        out.push({ path, contextKey: expression.contextKey, contextPath: expression.path });
    }
    return out;
}

/** Resolves every string leaf of `resolveValues`. Throws a {@link ContextExpressionError} when an
 *  `error:` pill finds no value. */
export function resolveContextDetailed(resolveValues: IValues, context: IDataContextState, currentPosition?: FieldPath): IResolveContextResult {
    let usedFallback: boolean | undefined;
    const fallbackPaths: FieldPath[] = [];
    const unresolved: IUnresolvedContextExpression[] = [];
    // `<contextKey>:<path>` of every lookup of the current leaf that found nothing.
    const missedLookups = new Set<string>();
    // Hids a path had to follow but the reference cache does not hold.
    const missingReferences = new Set<string>();
    // Hids whose cached record a path read.
    const followedReferences = new Set<string>();
    // Context keys a pill read that no scope publishes.
    const unpublishedKeys = new Set<string>();

    const lookupPath = (contextKey: string, path: string): unknown => {
        // Relative path → resolve against the current field position first.
        if (path.startsWith(".")) {
            path = Path.join(...(currentPosition ? currentPosition : ["/"]), path);
        }
        // One shared lookup across FE designer/runtime + backend.
        const { value: gotten, missingReference, followedReferences: followed } = resolveContextValueDetailed(context.data as ContextData, contextKey, path);
        if (missingReference) missingReferences.add(missingReference);
        for (const hid of followed ?? []) followedReferences.add(hid);
        // FE presentation extras: drop an empty array, compact a sparse one.
        if (Array.isArray(gotten) && gotten.length === 0) {
            return undefined;
        }
        if (Array.isArray(gotten)) {
            return compact(gotten);
        }
        return gotten;
    };

    const resolverContext: ResolverContext = {
        // Feed the loaded translation strings so `translate` pills resolve
        // their text (and replacer/plural) against the current language.
        translations: getTranslations(),
        // Report a `translate`/`t` source string with no translation to the
        // untranslated store — same collection as the frontend `t()`/`<T>`.
        onMissingKey: reportMissingTranslationKey,
        resolvePath(contextKey: string, path: string): unknown {
            if (!(contextKey in context.data)) unpublishedKeys.add(contextKey);
            const found = lookupPath(contextKey, path);
            if (found === undefined || found === null) missedLookups.add(`${contextKey}:${path}`);
            return found;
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
            missedLookups.clear();
            let result: ReturnType<typeof resolveTemplateDetailed>;
            try {
                result = resolveTemplateDetailed(value, resolverContext);
            } catch (e: unknown) {
                const fired = errorExpressionsOf(value, missedLookups, path);
                if (fired.length === 0) throw e;
                throw new ContextExpressionError(e instanceof Error ? e.message : String(e), fired, [...missingReferences], [...followedReferences], [...unpublishedKeys]);
            }
            if (result.usedFallback) {
                usedFallback = true;
                fallbackPaths.push(path);
                unresolved.push(...unresolvedExpressionsOf(value, missedLookups, path));
            }
            return result.value;
        }

        // Normal single value
        return value;
    };

    const resolved = runner(resolveValues) as IValues;
    return {
        resolved, usedFallback, fallbackPaths, unresolved,
        ...(missingReferences.size > 0 ? { missingReferences: [...missingReferences] } : {}),
        ...(followedReferences.size > 0 ? { followedReferences: [...followedReferences] } : {}),
        ...(unpublishedKeys.size > 0 ? { unpublishedKeys: [...unpublishedKeys] } : {}),
    };
}

export function resolveContext(resolveValues: IValues, context: IDataContextState, currentPosition?: FieldPath): IValues {
    return resolveContextDetailed(resolveValues, context, currentPosition).resolved;
}

interface IResolverResult<T extends IValues> {
    resolved: T | undefined,
    error: string | undefined,
    usedFallback?: boolean,
    fallbackPaths?: FieldPath[],
    /** See IResolveContextResult.unresolved — absent while nothing resolved. */
    unresolved?: IUnresolvedContextExpression[],
    /** With `error`: the `error:` pill(s) that found no value (see ContextExpressionError). */
    errorExpressions?: IUnresolvedContextExpression[],
    /** See IResolveContextResult.missingReferences — the hook loads them itself. */
    missingReferences?: string[],
    /** See IResolveContextResult.followedReferences — the hook keeps them fresh itself. */
    followedReferences?: string[],
    /** See IResolveContextResult.unpublishedKeys — also set with `error`. */
    unpublishedKeys?: string[],
    /** The hids of `missingReferences` whose load failed (403, 404, …): they will not come. A
     *  text stops waiting for them, a request keeps waiting. Absent when there are none. */
    failedReferences?: string[],
}

interface IResolveOptions {
    onChange?: (resolved: IValues | undefined) => void,
    currentPosition?: FieldPath,
}

/** What the resolver reads: every data context instance and the loaded reference records. */
const resolverSourceAtom = atom((get) => ({
    instances: get(dataContextInstancesAtom),
    references: get(referenceCacheAtom),
}));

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
            resolverSourceAtom,
            ({ instances, references }): IResolverResult<T> => {
                // Resolve against the MERGED chain (outermost → innermost, inner
                // wins) so a single template can reference keys from different
                // scopes — e.g. `currentUser` (root) alongside `contentId` /
                // `contentValues` (an inner form/display scope).
                // Each scope brings its context aliases (e.g. `contentValues` in a form scope).
                if (!chain.some((id) => instances[id])) return { resolved: undefined, error: undefined };
                let data: IDataContextState["data"] = mergeChainData(chain, instances);
                // The loaded records of the reference cache, for paths that follow a hid.
                data = withReferenceCache(data, references);
                const merged: IDataContextState = { _hid: "", owner: {} as IDataContextState["owner"], root: false, data };
                try {
                    const out = resolveContextDetailed(stableResolve, merged, stablePosition);
                    return {
                        resolved: out.resolved as T, error: undefined, usedFallback: out.usedFallback, fallbackPaths: out.fallbackPaths, unresolved: out.unresolved,
                        ...(out.missingReferences ? { missingReferences: out.missingReferences } : {}),
                        ...(out.followedReferences ? { followedReferences: out.followedReferences } : {}),
                        ...(out.unpublishedKeys ? { unpublishedKeys: out.unpublishedKeys } : {}),
                    };
                } catch (e: unknown) {
                    // An `error:` fallback without a message is an error all the same: callers
                    // test `error` for truthiness, and an empty one would let a request through.
                    const message = e instanceof Error ? e.message : String(e);
                    const errorExpressions = e instanceof ContextExpressionError ? e.expressions : undefined;
                    const missingReferences = e instanceof ContextExpressionError ? e.missingReferences : undefined;
                    const followedReferences = e instanceof ContextExpressionError ? e.followedReferences : undefined;
                    const unpublishedKeys = e instanceof ContextExpressionError ? e.unpublishedKeys : undefined;
                    return {
                        resolved: undefined, error: message || "A context value this expression needs is missing.", errorExpressions,
                        ...(missingReferences ? { missingReferences } : {}),
                        ...(followedReferences ? { followedReferences } : {}),
                        ...(unpublishedKeys ? { unpublishedKeys } : {}),
                    };
                }
            },
            isEqual,
        );
    }, [chain, stableResolve, stablePosition]);

    const output = useAtomValue(resolvedAtom);
    // Load the records the paths missed and keep the ones they read fresh.
    const references = useMemo(
        () => [...(output.missingReferences ?? []), ...(output.followedReferences ?? [])],
        [output.missingReferences, output.followedReferences],
    );
    const failed = useReferenceLoader(references);
    const failedReferences = useMemo(
        () => (output.missingReferences ?? []).filter((hid) => failed.includes(hid)),
        [output.missingReferences, failed],
    );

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

    return useMemo(
        () => (failedReferences.length > 0 ? { ...output, failedReferences } : output),
        [output, failedReferences],
    );
}

// Re-export for callers that still want full context access
export { useDataContext };
