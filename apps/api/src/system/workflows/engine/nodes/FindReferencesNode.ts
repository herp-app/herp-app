import type { ISchemaSearchConfig, IWorkflowNode } from "herp-types";
import type { IField } from "../../../fields/Field.js";
import type { IFilter } from "../../../filters/Filter.js";
import type SchemaBase from "../../../schemas/SchemaBase.js";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import ContentService from "../../../content/ContentService.js";
import EntityService from "../../../entities/EntityService.js";
import FilterService from "../../../filters/FilterService.js";
import ValidationError from "../../../schemas/ValidationError.js";
import { eachFieldDeep } from "../../../schemas/SchemaUtils.js";
import { sensitivePaths } from "../../../utils/sensitiveValues.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { ambientTenant, optionalString, requiredEntityBinding } from "./nodeInputs.js";
import { checkableName, validateEntityBinding } from "./configValidation.js";

/**
 * @file Node type `workflow/data/findReferences`: which records of one entity a text refers to.
 * Rules of the configuration look values up exactly in a field (`value`: the values input, e.g. a
 * sender address; `pattern`: what a regular expression finds in the text input, e.g. an order
 * number) or search a field full text (`search`: the terms input, e.g. a name, never a whole body).
 * Each record a rule hits scores the rule's weight (a full-text hit: weight × relevance); the rules
 * of one record combine (1 − ∏(1 − score)), so two independent hits outweigh one. The node reports
 * `found` when exactly one record reaches the threshold, `ambiguous` when several do, `none`
 * otherwise — it decides nothing itself, a workflow sets the reference. Structure-independent: which
 * entity, fields and patterns count is configuration.
 */

const LABEL = "Find references node";

type MatcherKind = "value" | "pattern" | "search";
type Status = "found" | "ambiguous" | "none";

/** One configured rule, read and checked. */
export interface IMatcher {
    /** 1-based row number, for messages. */
    row: number;
    kind: MatcherKind;
    /** The record's field by key, a dotted path into document fields; optional for `search`. */
    field?: string;
    pattern?: RegExp;
    /** How a pattern match becomes the looked-up value: `$1`…`$9` groups, `$0` the whole match. */
    format?: string;
    weight: number;
}

/** A record a rule hit, with the score and why. */
interface IHit {
    score: number;
    reason: string;
}

export interface ICandidate {
    hid: string;
    score: number;
    reason: string;
}

const DEFAULT_THRESHOLD = 0.8;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
/** Values a rule looks up per run — a text full of numbers must not turn into a query storm. */
const MAX_VALUES = 10;
/** Records one looked-up value may hit; more are ambiguous anyway. */
const LOOKUP_LIMIT = 20;
/** Search hits per term. */
const SEARCH_LIMIT = 10;
/** Full-text hits below this relevance are no evidence (all words must match anyway). */
const SEARCH_MIN_SCORE = 0.5;
/** How much text the patterns run over — the beginning of a mail holds what it refers to. */
const MAX_TEXT = 20_000;

/** Field types whose stored values a `value`/`pattern` rule compares with. */
const EXACT_TYPES = new Set(["string", "serial", "number", "percentage", "phone", "enumeration", "vocabulary", "reference", "referenceMultiple", "hid", "unknown"]);
/** Field types a `search` rule can restrict the full text to (leaf values of the index). */
const SEARCH_TYPES = new Set(["string", "serial", "number", "phone"]);
const NUMERIC_TYPES = new Set(["number", "percentage"]);
/** Record keys a rule must not override: the scopes a list read sets itself. */
const SYSTEM_KEYS = new Set(["tenant", "deleted"]);

const KINDS: Record<MatcherKind, string> = {
    value: "Value",
    pattern: "Pattern in text",
    search: "Full text",
};

function isKind(value: unknown): value is MatcherKind {
    return value === "value" || value === "pattern" || value === "search";
}

function text(value: unknown): string | undefined {
    if (typeof value === "number") { return String(value); }
    if (typeof value !== "string") { return undefined; }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

/** A list input (one value or a list of them) as distinct non-empty strings. */
export function stringList(raw: unknown): string[] {
    const entries = Array.isArray(raw) ? raw : [raw];
    const values: string[] = [];
    for (const entry of entries) {
        const value = text(entry);
        if (value !== undefined && !values.includes(value)) { values.push(value); }
    }
    return values;
}

/** The configured rules. Throws on a row that cannot work, naming it. */
export function readMatchers(raw: unknown): IMatcher[] {
    const rows = Array.isArray(raw) ? raw : [];
    return rows.map((entry, index) => {
        const row = index + 1;
        const values = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
        const kind = values.kind ?? "value";
        if (!isKind(kind)) {
            throw new Error(`rule ${row} has the unknown kind "${String(kind)}" — use ${Object.keys(KINDS).map((key) => `"${key}"`).join(", ")}`);
        }
        const fieldPath = text(values.field);
        if (!fieldPath && kind !== "search") {
            throw new Error(`rule ${row} (${KINDS[kind]}) names no field`);
        }
        let pattern: RegExp | undefined;
        if (kind === "pattern") {
            const source = typeof values.pattern === "string" ? values.pattern : "";
            if (source.length === 0) { throw new Error(`rule ${row} (${KINDS[kind]}) has no pattern`); }
            try {
                // Ignoring case: the format of the rule writes the value as the record stores it.
                pattern = new RegExp(source, "gi");
            } catch (error) {
                throw new Error(`rule ${row}: the pattern is no regular expression — ${(error as Error).message}`);
            }
        }
        const weight = values.weight === undefined || values.weight === null || values.weight === "" ? 1 : Number(values.weight);
        if (!Number.isFinite(weight) || weight <= 0 || weight > 1) {
            throw new Error(`rule ${row} has the weight ${String(values.weight)} — a weight lies above 0 and at most 1`);
        }
        return { row, kind, ...(fieldPath ? { field: fieldPath } : {}), ...(pattern ? { pattern } : {}), ...(text(values.format) ? { format: text(values.format) } : {}), weight };
    });
}

/** The threshold of the configuration, checked. */
export function readThreshold(raw: unknown): number {
    if (raw === undefined || raw === null || raw === "") { return DEFAULT_THRESHOLD; }
    const threshold = Number(raw);
    if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
        throw new Error(`has the threshold ${String(raw)} — a threshold lies above 0 and at most 1`);
    }
    return threshold;
}

/** The fields of a content schema by dotted path (a multiple's item fields under the multiple's path). */
function fieldsByPath(schema: SchemaBase): Map<string, IField> {
    const fields = new Map<string, IField>();
    eachFieldDeep(schema, (path, _name, entry) => {
        if (entry && typeof entry === "object" && typeof entry.fieldType === "string") {
            fields.set(path.join("."), entry);
        }
    });
    return fields;
}

/** The field type a value is compared as: a multiple compares its items. */
function comparedType(entry: IField): string {
    if (entry.fieldType !== "multiple") { return entry.fieldType; }
    const items = (entry as IField & { items?: unknown }).items;
    return items && typeof items === "object" ? String((items as { fieldType?: unknown }).fieldType) : "multiple";
}

function listOf(keys: string[]): string {
    const shown = keys.slice(0, 20).map((key) => `"${key}"`).join(", ");
    return keys.length > 20 ? `${shown} and ${keys.length - 20} more` : shown;
}

/**
 * Checks every rule against the entity: the field must exist (a filter drops a condition on a path
 * it does not know, and the rule would then hit every record), hold values the rule can compare,
 * be no scope the read sets itself and no sensitive field; a full-text rule needs the entity in the
 * search. Throws with what is there.
 */
export function checkMatchers(bundle: string, entity: string, matchers: IMatcher[]): void {
    const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
    const fields = fieldsByPath(schema);
    const filterable = FilterService.getInstance().getFilterSchema(schema);
    const sensitive = new Set(sensitivePaths(schema).map((path) => path.join(".")));
    const topKeys = [...fields.keys()].filter((key) => !key.includes(".") && !key.startsWith("_") && !SYSTEM_KEYS.has(key));

    for (const matcher of matchers) {
        const where = `rule ${matcher.row} (${KINDS[matcher.kind]})`;
        if (matcher.kind === "search") {
            const search = EntityService.getInstance().getEntityByName(bundle, entity)?.values.search as ISchemaSearchConfig | undefined;
            if (!search?.enabled) {
                throw new Error(`${where}: ${bundle}/${entity} is not in the full-text search — turn its search on, or match by value or pattern`);
            }
        }
        if (!matcher.field) { continue; }
        const path = matcher.field;
        if (SYSTEM_KEYS.has(path.split(".")[0]) || path.startsWith("_")) {
            throw new Error(`${where}: "${path}" is no field a rule can match`);
        }
        if (sensitive.has(path)) {
            throw new Error(`${where}: "${path}" is a sensitive field — it cannot be matched`);
        }
        const entry = fields.get(path);
        if (matcher.kind === "search") {
            if (!entry) {
                throw new Error(`${where}: ${bundle}/${entity} has no field "${path}". It has ${listOf(topKeys)}`);
            }
            const type = comparedType(entry);
            if (!SEARCH_TYPES.has(type)) {
                throw new Error(`${where}: "${path}" is a ${type} field — full text runs over text, number and serial fields`);
            }
            continue;
        }
        // The filter decides what a lookup keeps — below a dynamic document values field it knows
        // paths the schema has no entry for, which exist only at runtime.
        if (!filterable.isKnownPath(path)) {
            throw new Error(`${where}: ${bundle}/${entity} has no field "${path}". It has ${listOf(topKeys)}`);
        }
        if (!entry) { continue; }
        const type = comparedType(entry);
        if (!EXACT_TYPES.has(type)) {
            throw new Error(`${where}: "${path}" is a ${type} field — a rule compares values of a field such as text, number, serial or reference`);
        }
    }
}

/** A value a pattern found: as looked up (written by the rule's format) and as it stood in the text. */
export interface IFoundValue {
    value: string;
    match: string;
}

/** The values a pattern finds in a text, written by the rule's format. */
export function extractValues(source: string, matcher: IMatcher): IFoundValue[] {
    if (!matcher.pattern) { return []; }
    const found: IFoundValue[] = [];
    for (const match of source.matchAll(matcher.pattern)) {
        const written = matcher.format
            ? matcher.format.replace(/\$(\d)/g, (_, group: string) => match[Number(group)] ?? "")
            : (match[1] ?? match[0]);
        const value = written.trim();
        if (value.length > 0 && !found.some((entry) => entry.value === value)) { found.push({ value, match: match[0] }); }
        if (found.length >= MAX_VALUES) { break; }
    }
    return found;
}

/** Rule hits combined per record: 1 − ∏(1 − score), the reasons joined. */
export function rankCandidates(hitsPerMatcher: Array<Map<string, IHit>>): ICandidate[] {
    const combined = new Map<string, { miss: number; reasons: string[] }>();
    for (const hits of hitsPerMatcher) {
        for (const [hid, hit] of hits) {
            const entry = combined.get(hid) ?? { miss: 1, reasons: [] };
            entry.miss *= 1 - hit.score;
            entry.reasons.push(hit.reason);
            combined.set(hid, entry);
        }
    }
    return [...combined.entries()]
        .map(([hid, entry]) => ({ hid, score: Math.round((1 - entry.miss) * 1000) / 1000, reason: entry.reasons.join("; ") }))
        .sort((a, b) => b.score - a.score || a.hid.localeCompare(b.hid));
}

/** The decision over ranked candidates: found = exactly one reaches the threshold. */
export function decide(ranked: ICandidate[], threshold: number): Status {
    const reaching = ranked.filter((candidate) => candidate.score >= threshold).length;
    if (reaching === 1) { return "found"; }
    return reaching > 1 ? "ambiguous" : "none";
}

/** Keeps the better hit of a record within one rule — several values or terms of one rule do not add up. */
function keepBest(hits: Map<string, IHit>, hid: string, hit: IHit): void {
    const before = hits.get(hid);
    if (!before || before.score < hit.score) { hits.set(hid, hit); }
}

export class FindReferencesNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.findReferences,
        group: "data",
        label: "Find references",
        description: "Finds the records of an entity a text refers to — by exact values, patterns in the text and full text — and says whether one is certain",
        icon: "join_inner",
    };

    public override readonly summary = ["{config.entity}"];

    public override readonly configurationSchema = {
        bundle: bundleBindingField(),
        entity: entityBindingField(),
        matchers: field("matchers", "multiple", "Rules", {
            description: "How a record is recognised; a record several rules hit scores higher",
            items: field("matcher", "document", "Rule", {
                fields: {
                    kind: field("kind", "enumeration", "Kind", {
                        items: KINDS,
                        defaultValue: "value",
                        description: "Value: the values input equals the field. Pattern in text: what the pattern finds in the text input equals the field. Full text: the terms input found in the field (or anywhere in the record)",
                    }),
                    field: field("field", "string", "Field", {
                        optional: true,
                        description: "The record's field by key; a path into document fields with dots (customer.customerDetails.email)",
                    }),
                    pattern: field("pattern", "string", "Pattern", {
                        optional: true,
                        description: "Pattern in text: a regular expression, matched ignoring case, e.g. \\bA[-\\s]?(\\d{7})\\b",
                    }),
                    format: field("format", "string", "Value format", {
                        optional: true,
                        description: "Pattern in text: how a match becomes the stored value, e.g. A-$1 ($1 = first group, $0 = the whole match); the first group by default",
                    }),
                    weight: field("weight", "number", "Weight", {
                        optional: true,
                        defaultValue: 1,
                        options: { min: 0, max: 1 },
                        description: "Score of a hit (0–1); a full-text hit scores weight × relevance",
                    }),
                },
            }),
        }),
        threshold: field("threshold", "number", "Threshold", {
            optional: true,
            defaultValue: DEFAULT_THRESHOLD,
            options: { min: 0, max: 1 },
            description: "Score a record needs to count as found (default 0.8)",
        }),
        limit: field("limit", "number", "Candidates", {
            optional: true,
            defaultValue: DEFAULT_LIMIT,
            description: "How many candidates the node returns, best first (default 10, cap 50)",
        }),
    };

    public override readonly inputSchema = {
        text: field("text", "string", "Text", {
            optional: true,
            description: "Text the patterns run over, e.g. subject and body",
        }),
        values: field("values", "multiple", "Values", {
            optional: true,
            description: "Values the value rules look up, e.g. the sender address",
            items: field("value", "string", "Value"),
        }),
        terms: field("terms", "multiple", "Search terms", {
            optional: true,
            description: "Terms the full-text rules search one by one, e.g. the sender's name — never a whole text",
            items: field("term", "string", "Term"),
        }),
    };

    // Item fields carry explicit hids: their names repeat the top-level outputs (unique hids per schema).
    public override readonly outputSchema = {
        status: field("status", "string", "Status", { description: "found (exactly one record reaches the threshold), ambiguous (several do) or none" }),
        hid: field("hid", "string", "Found record", { optional: true, description: "The record — only when the status is found" }),
        score: field("score", "number", "Score", { description: "Score of the best candidate (0 without one)" }),
        reason: field("reason", "string", "Reason", { optional: true, description: "Why the best candidate scored" }),
        candidates: field("candidates", "multiple", "Candidates", {
            description: "Every record a rule hit, best first",
            items: field("candidate", "document", "Candidate", {
                fields: {
                    hid: field("hid", "string", "Record", { _hid: "workflowNodeField.candidate.hid" }),
                    score: field("score", "number", "Score", { _hid: "workflowNodeField.candidate.score" }),
                    reason: field("reason", "string", "Reason", { _hid: "workflowNodeField.candidate.reason" }),
                },
            }),
        }),
        hids: field("hids", "multiple", "Candidate hids", {
            description: "The candidates' hids, best first — feeds $in filters",
            items: field("candidateHid", "string", "Hid"),
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
        const config = (node.config ?? {}) as Record<string, unknown>;
        try {
            readThreshold(config.threshold);
            const matchers = readMatchers(config.matchers);
            if (checkableName(config.bundle) && checkableName(config.entity)) {
                checkMatchers(config.bundle, config.entity, matchers);
            }
        } catch (error) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}" ${(error as Error).message}`);
        }
    }

    public async execute({ config, inputs, context, user, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = requiredEntityBinding(LABEL, config);
        let matchers: IMatcher[];
        let threshold: number;
        try {
            threshold = readThreshold(config.threshold);
            matchers = readMatchers(config.matchers);
            if (matchers.length === 0) { throw new Error("has no rules"); }
            // Again at runtime: the entity may have changed since the workflow was saved.
            checkMatchers(bundle, entity, matchers);
        } catch (error) {
            throw new Error(`${LABEL} ${(error as Error).message}`);
        }
        const rawLimit = typeof config.limit === "number" && config.limit > 0 ? Math.floor(config.limit) : DEFAULT_LIMIT;
        const limit = Math.min(rawLimit, MAX_LIMIT);

        const fullText = optionalString(LABEL, inputs, "text") ?? "";
        // Whitespace runs collapse: a pattern like `\s*:?\s*` backtracks over a long one quadratically.
        const source = fullText.replace(/\s+/g, " ").slice(0, MAX_TEXT);
        const values = stringList(inputs.values).slice(0, MAX_VALUES);
        const terms = stringList(inputs.terms).slice(0, MAX_VALUES);
        const tenant = ambientTenant(context);
        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const fields = fieldsByPath(schema);
        /** Queries that hit more records than they return: asked again about the other rules' candidates. */
        const cut: Array<{ hits: Map<string, IHit>; ask: (hids: string[]) => Promise<void> }> = [];

        /** The condition a value is looked up with, or undefined when the field cannot hold it. */
        const conditionFor = (path: string, value: string): Record<string, unknown> | undefined => {
            const entry = fields.get(path);
            const asNumber = Number(value);
            if (entry && NUMERIC_TYPES.has(comparedType(entry))) {
                return Number.isFinite(asNumber) ? { $eq: asNumber } : undefined;
            }
            // Below a dynamic document values field the entry's type is unknown: a number may be stored as one.
            if (!entry && value.trim() !== "" && Number.isFinite(asNumber)) { return { $in: [value, asNumber] }; }
            return { $eq: value };
        };

        const lookup = async (matcher: IMatcher, value: string, found: string | undefined, hits: Map<string, IHit>) => {
            const path = matcher.field ?? "";
            const condition = conditionFor(path, value);
            if (!condition) { return; }
            const reason = found && found !== value ? `${path} = "${value}" (found "${found}")` : `${path} = "${value}"`;
            const run = async (only?: string[]): Promise<{ data: string[]; length: number } | undefined> => {
                try {
                    return await ContentResolver.getInstance().findContentHids({
                        user,
                        bundle,
                        entity,
                        tenant,
                        filter: { _hid: "", fields: { ...(only ? { _hid: { $in: only } } : {}), [path]: condition } } as unknown as IFilter,
                        limit: only ? only.length : LOOKUP_LIMIT,
                    });
                } catch (error) {
                    // A value the field cannot hold (no e-mail address for an e-mail field) hits nothing.
                    if (error instanceof ValidationError) {
                        log("info", `Rule ${matcher.row}: "${value}" skipped — ${error.message}`);
                        return undefined;
                    }
                    throw error;
                }
            };
            const result = await run();
            if (!result) { return; }
            for (const hid of result.data) { keepBest(hits, hid, { score: matcher.weight, reason }); }
            if (result.length > result.data.length) {
                log("warning", `Rule ${matcher.row}: ${path} = "${value}" hits ${result.length} records, ${result.data.length} are candidates`);
                cut.push({ hits, ask: async (only) => {
                    const more = await run(only);
                    for (const hid of more?.data ?? []) { keepBest(hits, hid, { score: matcher.weight, reason }); }
                } });
            }
        };

        const search = async (matcher: IMatcher, term: string, hits: Map<string, IHit>) => {
            const where = matcher.field ?? "text";
            const run = async (only?: string[]) => {
                const result = await ContentResolver.getInstance().search({
                    user,
                    tenant,
                    q: term,
                    types: [`${bundle}/${entity}`],
                    ...(only ? { filter: { _hid: "", fields: { _hid: { $in: only } } } as unknown as IFilter } : {}),
                    limit: only ? only.length : SEARCH_LIMIT,
                    page: 1,
                    ...(matcher.field ? { searchOn: [matcher.field] } : {}),
                    matchAllWords: true,
                    minScore: SEARCH_MIN_SCORE,
                    withScore: true,
                });
                for (const hit of result.hits) {
                    const relevance = typeof hit._score === "number" ? hit._score : 1;
                    keepBest(hits, String(hit._hid), {
                        score: matcher.weight * relevance,
                        reason: `${where} ~ "${term}" (${relevance.toFixed(2)})`,
                    });
                }
                return result;
            };
            const result = await run();
            if (result.total > result.hits.length) { cut.push({ hits, ask: async (only) => { await run(only); } }); }
        };

        const hitsPerMatcher: Array<Map<string, IHit>> = [];
        for (const matcher of matchers) {
            const hits = new Map<string, IHit>();
            if (matcher.kind === "value") {
                for (const value of values) { await lookup(matcher, value, undefined, hits); }
            } else if (matcher.kind === "pattern") {
                for (const { value, match } of extractValues(source, matcher)) { await lookup(matcher, value, match, hits); }
            } else {
                for (const term of terms) { await search(matcher, term, hits); }
            }
            hitsPerMatcher.push(hits);
        }

        // A query cut off at its limit says nothing about the records beyond it: without asking it
        // about the candidates the other rules found, one of them would lose that rule's score and
        // an even pair would read as one found record.
        if (cut.length > 0) {
            const candidateHids = [...new Set(hitsPerMatcher.flatMap((hits) => [...hits.keys()]))];
            for (const { hits, ask } of cut) {
                const missing = candidateHids.filter((hid) => !hits.has(hid));
                if (missing.length > 0) { await ask(missing); }
            }
        }

        const ranked = rankCandidates(hitsPerMatcher);
        const status = decide(ranked, threshold);
        const best = ranked[0];
        const candidates = ranked.slice(0, limit);
        const reaching = ranked.filter((candidate) => candidate.score >= threshold).length;
        log("info", `${bundle}/${entity}: ${ranked.length} candidate(s), ${status}${best ? ` — best ${best.hid} (${best.score}: ${best.reason})` : ""}`);
        return {
            outputs: {
                status,
                ...(status === "found" ? { hid: best.hid } : {}),
                score: best?.score ?? 0,
                ...(status === "found" ? { reason: best.reason }
                    : status === "ambiguous" ? { reason: `${reaching} records reach the threshold ${threshold}` }
                        : best ? { reason: `best ${best.score} stays below the threshold ${threshold}: ${best.reason}` } : {}),
                candidates,
                hids: candidates.map((candidate) => candidate.hid),
            },
            traceInputs: {
                text: fullText.length > 300 ? `${fullText.slice(0, 300)}…` : fullText,
                values,
                terms,
                candidates: candidates.slice(0, 5),
            },
        };
    }
}
