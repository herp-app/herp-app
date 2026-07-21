import _ from "lodash";
import { Query } from "mingo";
import { parseWorkflowConditions } from "herp-types";
import type { JobContext } from "../JobContext.js";

/**
 * Strict reading of a `conditions` config value (If/Switch cases, While,
 * scheduled-query trigger) — the shared herp-types implementation, re-exported
 * so engine code keeps one import site. Absent values yield `{}` (matches
 * everything, the behavior of an absent conditions config); UNREADABLE values
 * (broken JSON string, non-object) yield `undefined` — callers must fail
 * loudly instead of silently degrading to a match-all filter.
 */
export const parseConditions = parseWorkflowConditions;

export interface IEvaluatedConditions {
    matched: boolean;
    /** Everything the decision looked at: plain context-path keys → the value
     *  at that path on the snapshot, `{{…}}` expression keys → their resolved
     *  value. Recorded as the node run's inputs (trace visibility). */
    inspected: Record<string, unknown>;
}

/** Logical operators whose array items are nested queries — recursed for
 *  field-key collection and key rewriting. Every other `$…` key is a value
 *  operator ($eq/$gt/…), everything else is a field key. */
const LOGICAL_OPERATORS = new Set(["$and", "$or", "$nor"]);

/** All field keys of a mingo query: top-level keys plus recursion through
 *  `$and`/`$or`/`$nor` arrays. */
function collectFieldKeys(query: Record<string, unknown>, keys: Set<string> = new Set()): Set<string> {
    for (const [key, value] of Object.entries(query)) {
        if (key.startsWith("$")) {
            if (LOGICAL_OPERATORS.has(key) && Array.isArray(value)) {
                for (const item of value) {
                    if (item && typeof item === "object" && !Array.isArray(item)) {
                        collectFieldKeys(item as Record<string, unknown>, keys);
                    }
                }
            }
            continue;
        }
        keys.add(key);
    }
    return keys;
}

/** Rewrite field keys per `keyMap` (expression key → synthetic key), keeping
 *  operator keys and operand values untouched; recurses through the logical
 *  operator arrays like collectFieldKeys. */
function rewriteFieldKeys(query: Record<string, unknown>, keyMap: Map<string, string>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(query)) {
        if (key.startsWith("$")) {
            out[key] = LOGICAL_OPERATORS.has(key) && Array.isArray(value)
                ? value.map(item => item && typeof item === "object" && !Array.isArray(item)
                    ? rewriteFieldKeys(item as Record<string, unknown>, keyMap)
                    : item)
                : value;
            continue;
        }
        out[keyMap.get(key) ?? key] = value;
    }
    return out;
}

// ── Loose comparison ─────────────────────────────────────────────────

/** Comparison operators subject to loose type coercion. `$in`/`$nin` array
 *  elements count as equality operands. */
const EQUALITY_OPERATORS = new Set(["$eq", "$ne"]);
const ORDERING_OPERATORS = new Set(["$gt", "$gte", "$lt", "$lte"]);
const SET_OPERATORS = new Set(["$in", "$nin"]);

/** Operators that never look at the value's TYPE — safe next to a coerced
 *  document value. Everything else (e.g. `$regex`) pins its key to strict
 *  semantics: rewriting the document value would change that operator too. */
const TYPE_AGNOSTIC_OPERATORS = new Set(["$exists"]);

const DOC_SAFE_OPERATORS = new Set([
    ...EQUALITY_OPERATORS, ...ORDERING_OPERATORS, ...SET_OPERATORS, ...TYPE_AGNOSTIC_OPERATORS,
]);

/** The finite number a value represents: a finite number itself, or a
 *  non-empty string parsing to one. Everything else is not
 *  numeric-representable. */
function numericValue(value: unknown): number | undefined {
    if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
}

/** The boolean a value represents: a boolean itself, or the literal
 *  "true"/"false" string. */
function booleanValue(value: unknown): boolean | undefined {
    if (typeof value === "boolean") return value;
    if (value === "true") return true;
    if (value === "false") return false;
    return undefined;
}

/** True for a `{ $op: … }` operator map (all keys are operators) — as
 *  opposed to a short-form literal or a nested document-equality object. */
function isOperatorObject(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    return keys.length > 0 && keys.every(key => key.startsWith("$"));
}

interface IKeyComparisons {
    /** Every operator name constraining the key anywhere in the query
     *  (short-form literals count as `$eq`). */
    operators: Set<string>;
    /** Comparison operands with their operator family. */
    pairs: Array<{ operand: unknown; ordering: boolean }>;
}

/** Collect the comparison operands per field key across the whole query
 *  (recursing through `$and`/`$or`/`$nor`) — the input of the document-side
 *  coercion decision. */
function collectKeyComparisons(query: Record<string, unknown>, byKey: Map<string, IKeyComparisons>): Map<string, IKeyComparisons> {
    for (const [key, value] of Object.entries(query)) {
        if (key.startsWith("$")) {
            if (LOGICAL_OPERATORS.has(key) && Array.isArray(value)) {
                for (const item of value) {
                    if (item && typeof item === "object" && !Array.isArray(item)) {
                        collectKeyComparisons(item as Record<string, unknown>, byKey);
                    }
                }
            }
            continue;
        }
        let entry = byKey.get(key);
        if (!entry) {
            entry = { operators: new Set(), pairs: [] };
            byKey.set(key, entry);
        }
        if (isOperatorObject(value)) {
            for (const [op, operand] of Object.entries(value)) {
                entry.operators.add(op);
                if (EQUALITY_OPERATORS.has(op)) {
                    entry.pairs.push({ operand, ordering: false });
                } else if (ORDERING_OPERATORS.has(op)) {
                    entry.pairs.push({ operand, ordering: true });
                } else if (SET_OPERATORS.has(op) && Array.isArray(operand)) {
                    for (const element of operand) entry.pairs.push({ operand: element, ordering: false });
                }
            }
        } else {
            // Short-form literal — equality.
            entry.operators.add("$eq");
            entry.pairs.push({ operand: value, ordering: false });
        }
    }
    return byKey;
}

/** The loose target a STRING document value should be coerced to, given the
 *  comparison operands on its key: a number when some operand is a number
 *  (cross-type) or a numeric string under an ordering operator ("9" < "14");
 *  a boolean when some operand is a real boolean and the value is
 *  "true"/"false". No deciding pair → keep the string (strict). */
function docCoercionTarget(value: string, pairs: Array<{ operand: unknown; ordering: boolean }>): number | boolean | undefined {
    const asNumber = numericValue(value);
    const asBoolean = booleanValue(value);
    for (const { operand, ordering } of pairs) {
        if (asNumber !== undefined) {
            if (typeof operand === "number" && numericValue(operand) !== undefined) return asNumber;
            if (ordering && typeof operand === "string" && numericValue(operand) !== undefined) return asNumber;
        }
        if (asBoolean !== undefined && typeof operand === "boolean") return asBoolean;
    }
    return undefined;
}

/** Immutable set of a dotted path on the eval document: clones only the
 *  containers along the path (the document's nested values are LIVE context
 *  references — they must never be mutated). A broken path is left as-is. */
function withValueAtPath(root: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
    const segments = path.split(".");
    const clone = (container: unknown, depth: number): unknown => {
        if (depth === segments.length) return value;
        if (Array.isArray(container)) {
            const copy = [...container];
            copy[Number(segments[depth])] = clone(container[Number(segments[depth])], depth + 1);
            return copy;
        }
        if (container && typeof container === "object") {
            const record = container as Record<string, unknown>;
            return { ...record, [segments[depth]]: clone(record[segments[depth]], depth + 1) };
        }
        return container;
    };
    return clone(root, 0) as Record<string, unknown>;
}

/** Coerce STRING document values whose key's comparison operands demand a
 *  numeric/boolean reading — only where EVERY operator on the key is
 *  type-safe under the rewrite (comparisons + `$exists`). Returns a
 *  path-cloned copy; the input document is never mutated. */
function coerceDocumentValues(document: Record<string, unknown>, byKey: Map<string, IKeyComparisons>): Record<string, unknown> {
    let out = document;
    for (const [key, { operators, pairs }] of byKey) {
        if (![...operators].every(op => DOC_SAFE_OPERATORS.has(op))) continue;
        const observed: unknown = _.get(out, key);
        if (typeof observed !== "string") continue; // numbers/booleans already ARE the loose targets
        const target = docCoercionTarget(observed, pairs);
        if (target === undefined) continue;
        out = withValueAtPath(out, key, target);
    }
    return out;
}

/** Coerce a comparison OPERAND towards the (already coerced) document
 *  value's type: numeric strings become numbers against a number, literal
 *  "true"/"false" strings become booleans against a boolean. Everything
 *  else stays strict. */
function coerceOperand(observed: unknown, operand: unknown): unknown {
    if (typeof operand !== "string") return operand;
    if (typeof observed === "number") {
        const asNumber = numericValue(operand);
        if (asNumber !== undefined) return asNumber;
    }
    if (typeof observed === "boolean") {
        const asBoolean = booleanValue(operand);
        if (asBoolean !== undefined) return asBoolean;
    }
    return operand;
}

/** Rebuild the query with comparison operands coerced against the (already
 *  coerced) document values — `$eq`/`$ne`/orderings, `$in`/`$nin` elements
 *  and short-form literals; every other operator keeps its operand verbatim.
 *  Always returns a fresh object tree (the stored config is never mutated). */
function rewriteLooseOperands(query: Record<string, unknown>, document: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(query)) {
        if (key.startsWith("$")) {
            out[key] = LOGICAL_OPERATORS.has(key) && Array.isArray(value)
                ? value.map(item => item && typeof item === "object" && !Array.isArray(item)
                    ? rewriteLooseOperands(item as Record<string, unknown>, document)
                    : item)
                : value;
            continue;
        }
        const observed: unknown = _.get(document, key);
        if (isOperatorObject(value)) {
            const operators: Record<string, unknown> = {};
            for (const [op, operand] of Object.entries(value)) {
                if (EQUALITY_OPERATORS.has(op) || ORDERING_OPERATORS.has(op)) {
                    operators[op] = coerceOperand(observed, operand);
                } else if (SET_OPERATORS.has(op) && Array.isArray(operand)) {
                    operators[op] = operand.map(element => coerceOperand(observed, element));
                } else {
                    operators[op] = operand;
                }
            }
            out[key] = operators;
        } else {
            out[key] = coerceOperand(observed, value);
        }
    }
    return out;
}

/**
 * Loose comparison semantics for condition queries: mingo compares with
 * strict BSON typing, but context values routinely arrive as strings (e.g.
 * `{{date(HH)}}` resolves to "14") while condition operands are numbers —
 * and vice versa. For the comparison operators (`$eq`/`$ne`/`$gt`/`$gte`/
 * `$lt`/`$lte`, `$in`/`$nin` elements, short-form literals) both sides are
 * normalized onto COPIES before mingo runs:
 *
 *   - a numeric-representable string on either side is compared numerically
 *     against a number on the other (document values and operands coerce in
 *     both directions);
 *   - two numeric strings under an ORDERING operator compare numerically
 *     ("9" < "14" — lexicographic ordering of numeric strings is a trap);
 *   - the literal "true"/"false" strings compare loosely against booleans.
 *
 * Everything non-coercible keeps strict semantics ("abc" never $gt 5,
 * "abc" $eq "abc" stays a string match), and a key also constrained by a
 * type-sensitive operator (e.g. `$regex`) is left fully strict — rewriting
 * its document value would change that operator's result. Neither the
 * stored conditions nor the live context values are ever mutated.
 */
function applyLooseComparison(
    query: Record<string, unknown>,
    document: Record<string, unknown>,
): { query: Record<string, unknown>; document: Record<string, unknown> } {
    const byKey = collectKeyComparisons(query, new Map());
    if (byKey.size === 0) return { query, document };
    const coercedDocument = coerceDocumentValues(document, byKey);
    return { query: rewriteLooseOperands(query, coercedDocument), document: coercedDocument };
}

/**
 * Evaluate parsed conditions against the JOB CONTEXT ROOT of the given scope
 * (context-first conditions): field keys are context paths
 * (`trigger.content.amount`, `nodes.<id>.total`, `vars.counter`,
 * `workflow.name`, `loop.index`, `currentUser.…`) — OR computed expressions
 * (a key containing `{{`, e.g. `{{date(HH)}}`).
 *
 *   - Plain-path keys evaluate directly against the scope's evaluation
 *     snapshot (mingo resolves dotted paths natively).
 *   - Expression keys resolve against the job context (exactly like node
 *     input expressions — JobContext.resolveValue) and are rewritten to
 *     synthetic `__computed_<n>` keys on an eval document that also carries
 *     the snapshot.
 *
 * Comparison operators evaluate with LOOSE type semantics (see
 * applyLooseComparison): numeric-representable strings compare numerically
 * against numbers (both directions, and among each other under ordering
 * operators), "true"/"false" strings compare against booleans — everything
 * non-coercible stays strict.
 *
 * `inspected` records everything the decision looked at (path → observed
 * value, expression → resolved value) — the caller stores it as the run's
 * trace inputs. Empty conditions match everything. Callers keep failing
 * loudly on UNREADABLE conditions (parseConditions returning undefined)
 * BEFORE calling this.
 */
export function evaluateConditions(conditions: Record<string, unknown>, context: JobContext): IEvaluatedConditions {
    if (Object.keys(conditions).length === 0) return { matched: true, inspected: {} };

    const snapshot = context.buildEvaluationSnapshot();
    const inspected: Record<string, unknown> = {};
    const keyMap = new Map<string, string>();
    const computed: Record<string, unknown> = {};

    for (const key of collectFieldKeys(conditions)) {
        if (key.includes("{{")) {
            const synthetic = `__computed_${keyMap.size}`;
            keyMap.set(key, synthetic);
            // Resolved like node input expressions (deep-cloned, so the
            // inspected snapshot can never leak live context references).
            const resolved = context.resolveValue(key);
            computed[synthetic] = resolved;
            inspected[key] = resolved;
        } else {
            inspected[key] = _.get(snapshot, key);
        }
    }

    const query = keyMap.size > 0 ? rewriteFieldKeys(conditions, keyMap) : conditions;
    const evalDocument = keyMap.size > 0 ? { ...snapshot, ...computed } : snapshot;
    // Loose comparison (numeric/boolean coercion on copies) — plain-path and
    // computed keys alike; `inspected` keeps the RAW observed values.
    const loose = applyLooseComparison(query, evalDocument);
    const matched = new Query(loose.query).test(loose.document);
    // Deep-cloned: inspected path values are live references into the job
    // context, and the run snapshot is persisted (same guarantee as
    // JobContext.resolveInputs; context values are JSON-persisted, so the
    // structured clone is lossless).
    return { matched, inspected: structuredClone(inspected) };
}
