import type { ISyncTable, Transformers } from "../interfaces/interfaces.js";

/**
 * @file Checks a sync table definition (yml) before it is used and lists every problem it finds.
 */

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
    "measure",
    "resolve",
    "resolveMultiple",
    "rtfToText",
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
        case "measure": {
            const hasFixedUnit = t.unit !== undefined;
            const hasUnitMap = t.unitMap !== undefined;
            if (hasFixedUnit && !isString(t.unit))
                issues.push({ path: `${path}.unit`, message: "must be string" });
            if (hasFixedUnit && hasUnitMap)
                issues.push({ path, message: "unit and unitMap are mutually exclusive" });
            if (!hasFixedUnit && !hasUnitMap)
                issues.push({ path, message: "requires either unit or unitMap" });
            if (hasUnitMap) {
                if (!isObject(t.unitMap) || !Object.values(t.unitMap).every(isString))
                    issues.push({
                        path: `${path}.unitMap`,
                        message: "must be an object of external-key → herp-unit strings",
                    });
                // toHerp needs to know which source column carries the external key.
                if (wantsToHerp && !isString(t.unitColumn))
                    issues.push({
                        path: `${path}.unitColumn`,
                        message: "required when unitMap is used with direction toHerp/both",
                    });
            }
            if (t.toHerp !== undefined) {
                if (!isObject(t.toHerp))
                    issues.push({ path: `${path}.toHerp`, message: "must be object when set" });
                else if (t.toHerp.fallBackUnit !== undefined && !isString(t.toHerp.fallBackUnit))
                    issues.push({ path: `${path}.toHerp.fallBackUnit`, message: "must be string" });
            }
            if (t.toTable !== undefined) {
                if (!isObject(t.toTable))
                    issues.push({ path: `${path}.toTable`, message: "must be object when set" });
                else if (t.toTable.unitColumn !== undefined && !isString(t.toTable.unitColumn))
                    issues.push({ path: `${path}.toTable.unitColumn`, message: "must be string" });
            }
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
            if (t.reportFallback !== undefined && typeof t.reportFallback !== "boolean") {
                issues.push({ path: `${path}.reportFallback`, message: "must be boolean when set" });
            }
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
            if (t.reportFallback !== undefined && typeof t.reportFallback !== "boolean") {
                issues.push({ path: `${path}.reportFallback`, message: "must be boolean when set" });
            }
            if (wantsToHerp) {
                if (!isObject(t.toHerp))
                    issues.push({ path: `${path}.toHerp`, message: "required when direction includes toHerp" });
                else {
                    const th = t.toHerp as Record<string, unknown>;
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
            if (t.direction === "toTable" && !isObject(t.toTable)) {
                issues.push({ path: `${path}.toTable`, message: "required for direction toTable" });
            }
            if (isObject(t.toTable)) {
                const tt = t.toTable as Record<string, unknown>;
                if ("table" in tt && tt.lookupQuery === undefined) {
                    // Old configs used a { table, columnName } shape that was
                    // never implemented — one clear migration message beats a
                    // pile of generic "must be string" errors.
                    issues.push({
                        path: `${path}.toTable`,
                        message:
                            'legacy shape { table, columnName } detected (it was never implemented) — migrate to { lookupQuery: "SELECT ... WHERE <column> = %value%", columnName, herpField }',
                    });
                    break;
                }
                if (!isString(tt.lookupQuery))
                    issues.push({ path: `${path}.toTable.lookupQuery`, message: "must be string" });
                if (!isString(tt.columnName))
                    issues.push({ path: `${path}.toTable.columnName`, message: "must be string" });
                if (!isString(tt.herpField))
                    issues.push({ path: `${path}.toTable.herpField`, message: "must be string" });
                if (tt.join !== undefined && !isString(tt.join))
                    issues.push({ path: `${path}.toTable.join`, message: "must be string when set" });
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
 * Statically detectable emitColumn collisions: a measure's `toTable.unitColumn`
 * naming a column that an explicit mapping entry already claims would render
 * `UPDATE ... SET X=?, ..., X=?`. At runtime the mapping entry wins and the
 * emitted extra is dropped with a warning — flag it here so the config is
 * fixed instead.
 */
function checkEmitColumnCollisions(m: unknown, path: string, issues: ValidationIssue[]): void {
    if (!Array.isArray(m)) return;
    const entries = m.filter(isObject);
    const columns = new Set(entries.map((e) => e.column).filter(isString));
    entries.forEach((entry, idx) => {
        if (!Array.isArray(entry.transform)) return;
        entry.transform.forEach((t: unknown, ti: number) => {
            if (!isObject(t) || t.type !== "measure" || !isObject(t.toTable)) return;
            const unitColumn = (t.toTable as Record<string, unknown>).unitColumn;
            if (isString(unitColumn) && columns.has(unitColumn))
                issues.push({
                    path: `${path}[${idx}].transform[${ti}].toTable.unitColumn`,
                    message: `emitted column "${unitColumn}" collides with a mapping entry's column — the mapping entry wins and the emitted unit is dropped`,
                });
        });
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
    if (input.enabled !== undefined && typeof input.enabled !== "boolean")
        issues.push({ path: "enabled", message: "must be boolean" });

    // Hooks module: a bare filename inside configuration/ (no paths — the
    // orchestrator resolves it against the config dir), loaded like
    // cluster.cjs. Only meaningful for the toHerp row path.
    if (input.hooks !== undefined) {
        if (!isString(input.hooks) || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.c?js$/.test(input.hooks)) {
            issues.push({
                path: "hooks",
                message: "must be a plain .cjs/.js filename inside configuration/ (no path separators)",
            });
        } else if (!isObject(input.sync) || !(input.sync as Record<string, unknown>).toHerp) {
            issues.push({ path: "hooks", message: "requires a sync.toHerp block (hooks run in the toHerp row path)" });
        }
    }

    if (!isObject(input.sync)) {
        issues.push({ path: "sync", message: "must be object with toHerp/fromHerp" });
        throw new ValidationError(issues);
    }

    const sync = input.sync as Record<string, unknown>;

    // deleteMissing compares the rows of a toHerp run with the herp records, so it only exists
    // under sync.toHerp. Anywhere else (also on a table without toHerp) it is refused, not ignored.
    const misplacedDeleteMissing: Array<[string, unknown]> = [
        ["deleteMissing", input],
        ["sync.deleteMissing", sync],
        ["sync.fromHerp.deleteMissing", sync.fromHerp],
    ];
    for (const [path, holder] of misplacedDeleteMissing) {
        if (isObject(holder) && holder.deleteMissing !== undefined)
            issues.push({ path, message: "belongs under sync.toHerp (it needs a toHerp block)" });
    }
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
                if (main.byGroup !== undefined && !isString(main.byGroup))
                    issues.push({
                        path: "sync.toHerp.sources.main.byGroup",
                        message: "must be string when set",
                    });
                if (main.byKey !== undefined && !isString(main.byKey))
                    issues.push({
                        path: "sync.toHerp.sources.main.byKey",
                        message: "must be string when set",
                    });
                // present lists the rows deleteMissing keeps beyond the window of `all`.
                if (main.present !== undefined && !isString(main.present))
                    issues.push({ path: "sync.toHerp.sources.main.present", message: "must be string when set" });
                else if (main.present !== undefined && th.deleteMissing !== true)
                    issues.push({ path: "sync.toHerp.sources.main.present", message: "needs deleteMissing: true (it only serves it)" });
            }
            if (th.createOnly !== undefined && typeof th.createOnly !== "boolean")
                issues.push({ path: "sync.toHerp.createOnly", message: "must be boolean when set" });
            if (th.keepAuditFields !== undefined && typeof th.keepAuditFields !== "boolean")
                issues.push({ path: "sync.toHerp.keepAuditFields", message: "must be boolean when set" });

            // updateOnly writes onto records another table creates: it needs the key to find them,
            // and must neither aggregate into them nor delete them.
            if (th.updateOnly !== undefined && typeof th.updateOnly !== "boolean") {
                issues.push({ path: "sync.toHerp.updateOnly", message: "must be boolean when set" });
            } else if (th.updateOnly === true) {
                if (th.createOnly === true)
                    issues.push({ path: "sync.toHerp.updateOnly", message: "incompatible with createOnly (no herp-side key to find records by)" });
                if (th.deleteMissing === true)
                    issues.push({ path: "sync.toHerp.updateOnly", message: "incompatible with deleteMissing (the records belong to another table)" });
                if (th.aggregate !== undefined)
                    issues.push({ path: "sync.toHerp.updateOnly", message: "incompatible with aggregate (it only updates its parents anyway)" });
            }

            // retryLive: the delays in seconds of the further tries of a live change.
            if (
                th.retryLive !== undefined &&
                !(Array.isArray(th.retryLive) && th.retryLive.every((delay: unknown) => typeof delay === "number" && Number.isFinite(delay) && delay > 0))
            )
                issues.push({ path: "sync.toHerp.retryLive", message: "must be a list of delays in seconds, each above 0" });
            // keys.column is always required (row id for the hash table);
            // keys.herp only when documents are looked up by it — createOnly
            // targets (append-only, no herp-side key field) may omit it.
            if (!isObject(th.keys) || !isString(th.keys?.column)) {
                issues.push({ path: "sync.toHerp.keys", message: "must have column (and herp unless createOnly)" });
            } else if (!isString(th.keys?.herp) && th.createOnly !== true) {
                issues.push({ path: "sync.toHerp.keys.herp", message: "required unless createOnly is set" });
            }
            if (th.createOnly === true && th.aggregate !== undefined)
                issues.push({
                    path: "sync.toHerp.createOnly",
                    message: "incompatible with aggregate (groups need a parent lookup key)",
                });

            // Manual-curation guard: rows whose EXISTING herp record matches
            // the filter are never written. Matching needs the herp-side key.
            if (th.skip !== undefined) {
                if (!isObject(th.skip) || !isObject(th.skip.filter)) {
                    issues.push({
                        path: "sync.toHerp.skip",
                        message: "must be an object with a `filter` object (herp filter, e.g. { fields: { syncProtected: { $eq: true } } })",
                    });
                } else if (th.createOnly === true) {
                    issues.push({
                        path: "sync.toHerp.skip",
                        message: "incompatible with createOnly (no herp-side key to match records by)",
                    });
                }
            }

            // deleteMissing: records whose source row is gone are deleted after a complete bulk run.
            // It needs the herp key of every row read, including unchanged ones the mapping never
            // runs for, so the key must come from a mapping entry. Aggregates write into parent
            // records they do not own, and createOnly tables have no key to find records by.
            if (th.deleteMissing !== undefined && typeof th.deleteMissing !== "boolean") {
                issues.push({ path: "sync.toHerp.deleteMissing", message: "must be boolean when set" });
            } else if (th.deleteMissing === true) {
                if (th.aggregate !== undefined)
                    issues.push({
                        path: "sync.toHerp.deleteMissing",
                        message: "incompatible with aggregate (the parent records belong to another table)",
                    });
                if (th.createOnly === true)
                    issues.push({
                        path: "sync.toHerp.deleteMissing",
                        message: "incompatible with createOnly (no herp-side key to find records by)",
                    });
                else if (
                    th.aggregate === undefined &&
                    isString(th.keys?.herp) &&
                    !(Array.isArray(th.mapping) && th.mapping.some((m: unknown) => isObject(m) && m.herp === th.keys.herp))
                )
                    issues.push({
                        path: "sync.toHerp.deleteMissing",
                        message: "needs a mapping entry for keys.herp (the key of every row read is taken from it)",
                    });
            }

            // Child-table aggregation: rows GROUP into an array field on a
            // parent herp record; the row-level `mapping` may then be omitted.
            if (th.aggregate !== undefined) {
                if (!isObject(th.aggregate)) {
                    issues.push({ path: "sync.toHerp.aggregate", message: "must be object" });
                } else {
                    const agg = th.aggregate;
                    if (!isString(agg.groupBy))
                        issues.push({ path: "sync.toHerp.aggregate.groupBy", message: "must be string" });
                    else if (isString(th.keys?.column) && agg.groupBy !== th.keys.column)
                        issues.push({
                            path: "sync.toHerp.aggregate.groupBy",
                            message: "must equal keys.column (the parent grouping column)",
                        });
                    if (agg.sort !== undefined && !isString(agg.sort))
                        issues.push({ path: "sync.toHerp.aggregate.sort", message: "must be string when set" });
                    if (agg.keyFnc !== undefined && !isString(agg.keyFnc))
                        issues.push({ path: "sync.toHerp.aggregate.keyFnc", message: "must be string when set" });
                    // Concat mode: join + itemField come as a pair.
                    if (agg.join !== undefined && !isString(agg.join))
                        issues.push({ path: "sync.toHerp.aggregate.join", message: "must be string when set" });
                    if (agg.itemField !== undefined && !isString(agg.itemField))
                        issues.push({ path: "sync.toHerp.aggregate.itemField", message: "must be string when set" });
                    if (isString(agg.join) && !isString(agg.itemField))
                        issues.push({
                            path: "sync.toHerp.aggregate.itemField",
                            message: "required when join is set (names the item key that becomes the joined element)",
                        });
                    if (agg.itemField !== undefined && agg.join === undefined)
                        issues.push({
                            path: "sync.toHerp.aggregate.itemField",
                            message: "only meaningful together with join",
                        });
                    if (agg.parentValues !== undefined && !isObject(agg.parentValues))
                        issues.push({
                            path: "sync.toHerp.aggregate.parentValues",
                            message: "must be object (field path → value) when set",
                        });
                    // Whether the named table exists and is a row table needs all tables: Sync checks it at boot.
                    if (agg.followParent !== undefined && (!isString(agg.followParent) || agg.followParent.trim() === ""))
                        issues.push({
                            path: "sync.toHerp.aggregate.followParent",
                            message: "must be the name of a table when set",
                        });
                    // The engine fetches each group through byGroup — the old
                    // full-table-scan fallback is gone, so the query is now
                    // mandatory for aggregated tables.
                    if (!isString(th.sources?.main?.byGroup))
                        issues.push({
                            path: "sync.toHerp.sources.main.byGroup",
                            message: "required when aggregate is set (per-group fetch, %value% = group key)",
                        });
                    if (!Array.isArray(agg.item) || agg.item.length === 0)
                        issues.push({
                            path: "sync.toHerp.aggregate.item",
                            message: "must be a non-empty array of mapping entries",
                        });
                    else validateMapping(agg.item, "sync.toHerp.aggregate.item", issues);
                    if (!isString(th.keys?.herpField))
                        issues.push({
                            path: "sync.toHerp.keys.herpField",
                            message: "required when aggregate is set (parent array field to replace)",
                        });
                }
            }

            if (th.mapping !== undefined || th.aggregate === undefined) {
                validateMapping(th.mapping, "sync.toHerp.mapping", issues);
            }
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
            checkEmitColumnCollisions(fh.mapping, "sync.fromHerp.mapping", issues);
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
