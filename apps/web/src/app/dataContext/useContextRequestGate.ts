import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "jotai";
import { useSystemLogMessage } from "../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../components/systemLogMessages/utils";
import { DataContextChainContext, dataContextInstancesAtom, readableData } from "./DataContext";
import { describeUnresolved, type IUnresolvedContextExpression } from "./unresolvedContext";

/**
 * @file Fail-closed gate for a request built from resolved context expressions: blocked while an
 * expression has no value, "stalled" once the wait outlasts a short grace period. A stall whose
 * context key no data context in reach publishes (a placeholder pill's or an `error:` pill's) is a
 * configuration mistake and gets one client-side system log entry; a published key without a
 * value here is an expected state. A key served by a context alias counts as published.
 */

/** How long a request waits for a context value before the wait counts as stalled. Publishers
 *  fill their keys right after mount (effects, the session's user and tenant), so a value that
 *  has not arrived by then is not available in this scope. */
export const CONTEXT_WAIT_GRACE_MS = 1500;

export interface IContextRequestGateInput {
    /** The unresolved expressions of the request (see useDataContextResolver). */
    unresolved?: IUnresolvedContextExpression[];
    /** The resolver's error — an `error:` pill without a value; its text is the author's hint. */
    error?: string;
    /** The `error:` pill(s) behind `error` (see useDataContextResolver): their context key is
     *  checked like an unresolved expression's. */
    errorExpressions?: IUnresolvedContextExpression[];
    /** There is something to resolve, but nothing resolved at all (no data context in reach). */
    unavailable?: boolean;
}

export interface IContextRequestGate {
    /** The request must not be sent. */
    blocked: boolean;
    /** Blocked for longer than the grace period: the value is not coming by itself — say so. */
    stalled: boolean;
    /** What the request waits for, e.g. `currentUser:/currentUser`. */
    waitingFor: string[];
    /** The resolver's error message, when an `error:` pill blocks. */
    error?: string;
}

/** The waited-for expressions (`key:path`, once each) whose context key no data context of
 *  `chain` publishes at all. */
function unpublishedOf(
    unresolved: IUnresolvedContextExpression[] | undefined,
    chain: string[],
    instances: Record<string, { data: Record<string, unknown> } | undefined>,
): string[] {
    // A key served by a context alias (contentValues in a form) counts as published.
    const published = (key: string) => chain.some((id) => key in (readableData(instances[id]) ?? {}));
    return describeUnresolved((unresolved ?? []).filter((entry) => !published(entry.contextKey)));
}

/**
 * Decides whether a request built from resolved context expressions may be sent. A request never
 * carries an unresolved expression's placeholder and never drops its condition (that would widen
 * the result): it waits. A wait that outlasts {@link CONTEXT_WAIT_GRACE_MS} is `stalled` — the
 * caller then shows why nothing is loaded. With `diagnostic` (a short name of the caller) a stall
 * also adds one client system log entry (Logs page, no toast), but only for a configuration
 * mistake: a context key that no data context in reach publishes — of a placeholder pill or of an
 * `error:` pill — or no data context at all. A published key without a value here (an empty form
 * field, a record without that value) is an expected state and stays out of the log, also behind
 * an `error:` pill (its text is the author's own hint). Returns a stable object.
 */
export default function useContextRequestGate(input: IContextRequestGateInput, options?: { diagnostic?: string }): IContextRequestGate {
    const { unresolved, error, errorExpressions, unavailable } = input;
    const waitingFor = useMemo(() => describeUnresolved(unresolved), [unresolved]);
    const blocked = !!error || !!unavailable || waitingFor.length > 0;
    // Identifies one wait: a different reason starts a new grace period.
    const waitKey = blocked ? (error ?? (waitingFor.join(", ") || "unavailable")) : "";

    const [stalledKey, setStalledKey] = useState<string | undefined>(undefined);
    useEffect(() => {
        if (!waitKey) {
            // A resolved wait is over: the next one gets its full grace period again.
            setStalledKey(undefined);
            return;
        }
        const timer = setTimeout(() => setStalledKey(waitKey), CONTEXT_WAIT_GRACE_MS);
        return () => clearTimeout(timer);
    }, [waitKey]);
    const stalled = !!waitKey && stalledKey === waitKey;

    const { addMessage } = useSystemLogMessage();
    const diagnostic = options?.diagnostic;
    const chain = useContext(DataContextChainContext);
    // Read once when a wait stalls — subscribing would re-render the caller on every context write.
    const store = useStore();
    // The latest expressions, without making a new array identity a new stall.
    const unresolvedRef = useRef(unresolved);
    unresolvedRef.current = unresolved;
    const errorExpressionsRef = useRef(errorExpressions);
    errorExpressionsRef.current = errorExpressions;
    // The fired `error:` pills as a value: another pill behind the same message keeps the wait the
    // user sees, but its key is checked again.
    const errorFor = useMemo(() => describeUnresolved(errorExpressions).join(", "), [errorExpressions]);
    useEffect(() => {
        if (!stalled || !diagnostic) return;
        // The resolver only reports an error while a data context is in reach: then its pills'
        // keys are checked, never "no data context".
        const noContext = !error && !!unavailable;
        const waitedFor = error ? errorExpressionsRef.current : unresolvedRef.current;
        const unpublished = noContext ? [] : unpublishedOf(waitedFor, chain, store.get(dataContextInstancesAtom));
        if (!noContext && unpublished.length === 0) return;
        addMessage({
            ...clientMessage({
                message: noContext
                    ? `${diagnostic}: no request sent, there is no data context here to resolve its filter`
                    : `${diagnostic}: no request sent, its filter needs context keys that no data context here publishes: ${unpublished.join(", ")}`,
                variant: "warning",
                category: "administration",
            }),
            readableOnUi: false,
        });
    }, [stalled, waitKey, error, errorFor, unavailable, chain, store, diagnostic, addMessage]);

    return useMemo(() => ({ blocked, stalled, waitingFor, error }), [blocked, stalled, waitingFor, error]);
}
