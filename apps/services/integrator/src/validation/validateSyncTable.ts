import type { ISyncTable, Transformers } from "../interfaces/interfaces.js";

export interface ValidationIssue {
    path: string;
    message: string;
}

export class ValidationError extends Error {
    public readonly issues: ValidationIssue[];
    constructor(issues: ValidationIssue[]) {
        super(`SyncTable validation failed:\n${issues.map((i) => `  - ${i.path}: ${i.message}`).join("\n")}`);
        this.issues = issues;
    }
}

const TRANSFORMER_TYPES = new Set([
    "addStrings",
    "customFunction",
    "resolve",
    "resolveMultiple",
    "toDataType",
]);

const DIRECTIONS = new Set(["toHerp", "toTable", "both"]);

const DATA_TYPES = new Set(["number", "string", "date", "boolean"]);

function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isString(v: unknown): v is string {
    return typeof v === "string";
}

function validateTransformer(t: unknown, path: string, issues: ValidationIssue[], dir: "toHerp" | "toTable" | "both"): void {
    if (!isObject(t)) {
        issues.push({ path, message: "must be an object" });
        return;
    }

    if (!isString(t.type) || !TRANSFORMER_TYPES.has(t.type)) {
        issues.push({
            path: `${path}.type`,
            message: `must be one of ${Array.from(TRANSFORMER_TYPES).join(", ")}`,
        });
        return;
    }

    if (!isString(t.direction) || !DIRECTIONS.has(t.direction)) {
        issues.push({ path: `${path}.direction`, message: "must be toHerp, toTable or both" });
    }

    const wantsToHerp = t.direction === "toHerp" || t.direction === "both";
    const wantsToTable = t.direction === "toTable" || t.direction === "both";

    switch (t.type) {
        case "addStrings": {
            if (t.prefix !== undefined && !isString(t.prefix))
                issues.push({ path: `${path}.prefix`, message: "must be string" });
            if (t.suffix !== undefined && !isString(t.suffix))
                issues.push({ path: `${path}.suffix`, message: "must be string" });
            if (t.mode !== undefined && t.mode !== "append" && t.mode !== "prepend")
                issues.push({ path: `${path}.mode`, message: "must be append or prepend" });
            break;
        }
        case "toDataType": {
            if (!isString(t.dataType) || !DATA_TYPES.has(t.dataType))
                issues.push({
                    path: `${path}.dataType`,
                    message: `must be one of ${Array.from(DATA_TYPES).join(", ")}`,
                });
            break;
        }
        case "customFunction": {
            // No required structural fields; valueFnc lookup happens at runtime.
            if (wantsToHerp && t.toHerp !== undefined && !isObject(t.toHerp))
                issues.push({ path: `${path}.toHerp`, message: "must be object when set" });
            if (wantsToTable && t.toTable !== undefined && !isObject(t.toTable))
                issues.push({ path: `${path}.toTable`, message: "must be object when set" });
            break;
        }
        case "resolve": {
            // "direction: both" needs AT LEAST one side defined. "toHerp" and
            // "toTable" each require that exact side. Whichever side IS defined
            // must be well-shaped.
            if (t.direction === "toHerp" && !isObject(t.toHerp)) {
                issues.push({ path: `${path}.toHerp`, message: "required for direction toHerp" });
            }
            if (t.direction === "toTable" && !isObject(t.toTable)) {
                issues.push({ path: `${path}.toTable`, message: "required for direction toTable" });
            }
            if (t.direction === "both" && !isObject(t.toHerp) && !isObject(t.toTable)) {
                issues.push({
                    path,
                    message: "direction 'both' requires at least one of toHerp / toTable",
                });
            }
            if (isObject(t.toHerp)) {
                if (!isString((t.toHerp as any).entity))
                    issues.push({ path: `${path}.toHerp.entity`, message: "must be string" });
                if (!isString((t.toHerp as any).fieldName))
                    issues.push({ path: `${path}.toHerp.fieldName`, message: "must be string" });
            }
            if (isObject(t.toTable)) {
                const tt = t.toTable as any;
                if (!isString(tt.lookupQuery))
                    issues.push({ path: `${path}.toTable.lookupQuery`, message: "must be string" });
                if (!isString(tt.columnName))
                    issues.push({ path: `${path}.toTable.columnName`, message: "must be string" });
                if (!isString(tt.herpField))
                    issues.push({ path: `${path}.toTable.herpField`, message: "must be string" });
            }
            break;
        }
        case "resolveMultiple": {
            if (wantsToHerp) {
                if (!isObject(t.toHerp))
                    issues.push({ path: `${path}.toHerp`, message: "required when direction includes toHerp" });
                else {
                    const th = t.toHerp as any;
                    if (!isString(th.entity))
                        issues.push({ path: `${path}.toHerp.entity`, message: "must be string" });
                    if (!isString(th.fieldName))
                        issues.push({ path: `${path}.toHerp.fieldName`, message: "must be string" });
                    if (!isString(th.query))
                        issues.push({ path: `${path}.toHerp.query`, message: "must be string" });
                    if (!isString(th.columnName))
                        issues.push({ path: `${path}.toHerp.columnName`, message: "must be string" });
                }
            }
            break;
        }
    }

    void wantsToHerp;
    void wantsToTable;
}

function validateMapping(m: unknown, path: string, issues: ValidationIssue[]): void {
    if (!Array.isArray(m)) {
        issues.push({ path, message: "must be an array" });
        return;
    }
    m.forEach((entry, idx) => {
        const p = `${path}[${idx}]`;
        if (!isObject(entry)) {
            issues.push({ path: p, message: "must be an object" });
            return;
        }
        if (!isString(entry.herp))
            issues.push({ path: `${p}.herp`, message: "must be a non-empty string" });
        if (!isString(entry.column))
            issues.push({ path: `${p}.column`, message: "must be a non-empty string" });
        if (entry.fallbackColumns !== undefined) {
            if (!Array.isArray(entry.fallbackColumns) || !entry.fallbackColumns.every(isString))
                issues.push({
                    path: `${p}.fallbackColumns`,
                    message: "must be an array of strings",
                });
        }
        if (entry.mandatory !== undefined && typeof entry.mandatory !== "boolean")
            issues.push({ path: `${p}.mandatory`, message: "must be boolean" });
        if (entry.transform !== undefined) {
            if (!Array.isArray(entry.transform))
                issues.push({ path: `${p}.transform`, message: "must be array of transformers" });
            else {
                entry.transform.forEach((t: Transformers, i: number) =>
                    validateTransformer(
                        t,
                        `${p}.transform[${i}]`,
                        issues,
                        (t as any)?.direction ?? "both",
                    ),
                );
            }
        }
    });
}

/**
 * Validates a parsed YAML object against the {@link ISyncTable} schema.
 *
 * Throws {@link ValidationError} with a list of every problem found
 * (not just the first). Returns the value typed as `ISyncTable` so callers
 * can drop the cast.
 */
export function validateSyncTable(input: unknown, filename?: string): ISyncTable {
    const issues: ValidationIssue[] = [];

    if (!isObject(input)) {
        issues.push({ path: "$", message: "root must be an object" });
        throw new ValidationError(issues);
    }

    if (!isString(input.name)) issues.push({ path: "name", message: "must be string" });
    if (!isString(input.serviceName))
        issues.push({ path: "serviceName", message: "must be string" });
    if (!isString(input.table)) issues.push({ path: "table", message: "must be string" });
    if (!isString(input.entity)) issues.push({ path: "entity", message: "must be string" });

    if (input.entity && isString(input.entity) && !input.entity.includes("__")) {
        issues.push({ path: "entity", message: "must be in `bundle__entity` format" });
    }

    if (input.syncOrder !== undefined && typeof input.syncOrder !== "number")
        issues.push({ path: "syncOrder", message: "must be number" });

    if (!isObject(input.sync)) {
        issues.push({ path: "sync", message: "must be object with toHerp/fromHerp" });
        throw new ValidationError(issues);
    }

    const sync = input.sync as Record<string, unknown>;
    if (!sync.toHerp && !sync.fromHerp)
        issues.push({ path: "sync", message: "must define at least one of toHerp / fromHerp" });

    if (sync.toHerp) {
        if (!isObject(sync.toHerp)) {
            issues.push({ path: "sync.toHerp", message: "must be object" });
        } else {
            const th: any = sync.toHerp;
            if (!isObject(th.sources) || !isObject(th.sources?.main))
                issues.push({ path: "sync.toHerp.sources.main", message: "required" });
            else {
                const main = th.sources.main;
                for (const k of ["all", "count", "id"]) {
                    if (!isString(main[k]))
                        issues.push({ path: `sync.toHerp.sources.main.${k}`, message: "must be string" });
                }
            }
            if (!isObject(th.keys) || !isString(th.keys?.herp) || !isString(th.keys?.column))
                issues.push({ path: "sync.toHerp.keys", message: "must have herp and column" });
            validateMapping(th.mapping, "sync.toHerp.mapping", issues);
        }
    }

    if (sync.fromHerp) {
        if (!isObject(sync.fromHerp)) {
            issues.push({ path: "sync.fromHerp", message: "must be object" });
        } else {
            const fh: any = sync.fromHerp;
            if (!isObject(fh.destination))
                issues.push({ path: "sync.fromHerp.destination", message: "must be object" });
            else {
                for (const k of ["update", "exists", "insert"]) {
                    if (!isString(fh.destination[k]))
                        issues.push({
                            path: `sync.fromHerp.destination.${k}`,
                            message: "must be string",
                        });
                }
            }
            if (!isObject(fh.keys) || !isString(fh.keys?.herp) || !isString(fh.keys?.column))
                issues.push({ path: "sync.fromHerp.keys", message: "must have herp and column" });
            validateMapping(fh.mapping, "sync.fromHerp.mapping", issues);
        }
    }

    if (issues.length > 0) {
        if (filename) {
            issues.forEach((i) => (i.path = `${filename}:${i.path}`));
        }
        throw new ValidationError(issues);
    }

    return input as unknown as ISyncTable;
}
