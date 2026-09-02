/**
 * Cluster dry run (plan §1.4 / C2): fetch every source row through a
 * READ-ONLY paged SELECT on the source adapter, run {@link clusterRows}
 * and write one CSV report. Deliberately bypasses AdapterTable / CDC — this
 * is analysis, not synchronization: no hashes, no herp writes, no triggers.
 *
 * All domain knowledge (task identity, query, column mapping, report labels,
 * clustering vocabulary) comes from the rules module
 * `configuration/cluster.cjs` — unversioned domain configuration loaded like
 * `configuration/sync.cjs`. This file keeps the mechanics: loading/validating
 * the rules module, paging, row mapping, CSV escaping/writing and run
 * bookkeeping.
 */
import type Adapter from "../adapter/Adapter.js";
import Fs from "node:fs";
import Path from "node:path";
import { createRequire } from "node:module";
import { buildRunId, csvEscape } from "../sync/RunReport.js";
import {
    clusterRows,
    type IClusterResult,
    type IClusterRow,
    type IClusterRules,
} from "./clusterEngine.js";

export const CLUSTER_PAGE_SIZE = 500;

/** Source column names for the generic engine inputs, declared by the rules. */
export interface IClusterSourceColumns {
    id: string;
    sourceKey: string;
    label: string;
    attributeA?: string;
    attributeB?: string;
    unit?: string;
    /** Column holding the active flag; rows without it count as active. */
    activeFlag?: string;
}

/** Read-only source declaration (same placeholder contract as the sync ymls). */
export interface IClusterSource {
    /** Name of the configured adapter service to query. */
    serviceName: string;
    /** Paged SELECT with `%limit%` / `%skip%` placeholders. */
    query: string;
    columns: IClusterSourceColumns;
    /** activeFlag value (trimmed, case-insensitive) that counts as active. */
    activeValue?: string;
}

/** CSV header labels for the two generic attribute columns. */
export interface IClusterReportLabels {
    attributeALabel?: string;
    attributeBLabel?: string;
}

/**
 * Task identity declared by the rules module: how the clustering task is
 * registered (name/path/label via {@link clusterTaskPath}) and how the CSV
 * report file is named. Domain configuration — src/ carries no task names.
 */
export interface IClusterTask {
    /** Task name (camelCase); also drives the task route path. */
    name: string;
    /** Human-readable task title shown in the UI. */
    label: string;
    /** Report filename prefix: `<reportBaseName>-<runId>.csv`. */
    reportBaseName: string;
}

/** Full shape of the `configuration/cluster.cjs` module. */
export interface IClusterRulesModule extends IClusterRules {
    task: IClusterTask;
    source: IClusterSource;
    report?: IClusterReportLabels;
}

/** Task-status payload of one clustering run. */
export interface IClusterRunStatus {
    totalRows: number;
    clusterCount: number;
    singleMemberClusters: number;
    reportPath: string;
    /** Set when the last run crashed; the other fields then describe no run. */
    error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function fail(file: string, problem: string): never {
    throw new Error(
        `Invalid cluster rules in ${file}: ${problem}. ` +
            "The file must export the cluster domain rules " +
            "(normalizeLabel, genericKeyTokens, task.{name,label,reportBaseName}, " +
            "source.{serviceName,query,columns}, ...).",
    );
}

function requireStringArray(value: unknown, name: string, file: string): void {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
        fail(file, `"${name}" must be an array of strings`);
    }
}

function requireOptionalFunction(value: unknown, name: string, file: string): void {
    if (value !== undefined && typeof value !== "function") {
        fail(file, `"${name}" must be a function when present`);
    }
}

function requireOptionalString(value: unknown, name: string, file: string): void {
    if (value !== undefined && typeof value !== "string") {
        fail(file, `"${name}" must be a string when present`);
    }
}

/**
 * Basic shape validation of a loaded rules module: required keys present and
 * of the right kind. Throws a helpful error naming the file. Exported for
 * tests; {@link loadClusterRules} applies it to `configuration/cluster.cjs`.
 */
export function validateClusterRules(value: unknown, file: string): IClusterRulesModule {
    if (!isRecord(value)) fail(file, "module.exports must be an object");
    if (typeof value.normalizeLabel !== "function") {
        fail(file, `"normalizeLabel" must be a function (label) => string[]`);
    }
    requireStringArray(value.genericKeyTokens, "genericKeyTokens", file);
    if (value.pluralSuffixes !== undefined) {
        requireStringArray(value.pluralSuffixes, "pluralSuffixes", file);
    }
    requireOptionalFunction(value.foldKeyToken, "foldKeyToken", file);
    requireOptionalFunction(value.suggestType, "suggestType", file);
    requireOptionalFunction(value.suggestProductName, "suggestProductName", file);

    const task = value.task;
    if (!isRecord(task)) fail(file, `"task" must be an object ({name, label, reportBaseName})`);
    if (typeof task.name !== "string" || !/^[a-z][A-Za-z0-9]*$/.test(task.name)) {
        fail(file, `"task.name" must be a camelCase task name (e.g. "clusterThings")`);
    }
    if (typeof task.label !== "string" || task.label.trim().length === 0) {
        fail(file, `"task.label" must be a non-empty task title`);
    }
    if (
        typeof task.reportBaseName !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(task.reportBaseName)
    ) {
        fail(file, `"task.reportBaseName" must be a filename-safe report prefix`);
    }

    const source = value.source;
    if (!isRecord(source)) fail(file, `"source" must be an object`);
    if (typeof source.serviceName !== "string" || source.serviceName.length === 0) {
        fail(file, `"source.serviceName" must name the adapter service to query`);
    }
    if (
        typeof source.query !== "string" ||
        !source.query.includes("%limit%") ||
        !source.query.includes("%skip%")
    ) {
        fail(file, `"source.query" must be a SELECT containing %limit% and %skip% placeholders`);
    }
    const columns = source.columns;
    if (!isRecord(columns)) fail(file, `"source.columns" must be an object`);
    for (const required of ["id", "sourceKey", "label"] as const) {
        if (typeof columns[required] !== "string") {
            fail(file, `"source.columns.${required}" must be a source column name`);
        }
    }
    for (const optional of ["attributeA", "attributeB", "unit", "activeFlag"] as const) {
        requireOptionalString(columns[optional], `source.columns.${optional}`, file);
    }
    if (columns.activeFlag !== undefined && typeof source.activeValue !== "string") {
        fail(file, `"source.activeValue" is required when "source.columns.activeFlag" is set`);
    }
    if (value.report !== undefined) {
        if (!isRecord(value.report)) fail(file, `"report" must be an object`);
        requireOptionalString(value.report.attributeALabel, "report.attributeALabel", file);
        requireOptionalString(value.report.attributeBLabel, "report.attributeBLabel", file);
    }
    return value as unknown as IClusterRulesModule;
}

const requireCjs = createRequire(import.meta.url);

/**
 * Load the domain rules module (CommonJS, like `configuration/sync.cjs`).
 * Returns `undefined` when the file does not exist — callers then skip the
 * cluster feature. Throws (naming the file) when it exists but does not load
 * cleanly or fails the shape validation.
 */
export function loadClusterRules(filePath: string): IClusterRulesModule | undefined {
    if (!Fs.existsSync(filePath)) return undefined;
    let mod: unknown;
    try {
        mod = requireCjs(filePath);
    } catch (e) {
        throw new Error(`Failed to load cluster rules from ${filePath}: ${(e as Error).message}`);
    }
    return validateClusterRules(mod, filePath);
}

/**
 * Task route path derived from the rules-declared task name: camelCase to
 * kebab-case under the sync prefix (e.g. "clusterThings" ->
 * "/sync/cluster-things"), so deployments keep their route stable across
 * engine versions without src/ ever naming a task.
 */
export function clusterTaskPath(taskName: string): string {
    return `/sync/${taskName.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

const FIXED_HEADER_LEFT = [
    "clusterKey",
    "label",
    "count",
    "activeCount",
    "inactiveCount",
    "suggestedProductName",
    "suggestedProductType",
];

function joinValueCounts(values: Array<{ value: string; count: number }>): string {
    return values.map((v) => `${v.value} (${v.count})`).join(" | ");
}

/** Render the cluster result as CSV (one row per cluster, largest first). */
export function renderClusterCsv(result: IClusterResult, labels: IClusterReportLabels = {}): string {
    const header = [
        ...FIXED_HEADER_LEFT,
        labels.attributeALabel ?? "topAttributeA",
        labels.attributeBLabel ?? "topAttributeB",
        "topUnit",
        "samples",
    ];
    const lines = [header.join(",")];
    for (const c of result.clusters) {
        lines.push(
            [
                c.key,
                c.label,
                c.count,
                c.activeCount,
                c.count - c.activeCount,
                c.suggestedProductName,
                c.suggestedProductType,
                joinValueCounts(c.topAttributeA),
                joinValueCounts(c.topAttributeB),
                c.topUnit,
                c.samples.map((s) => `${s.sourceKey}: ${s.label}`).join(" | "),
            ]
                .map(csvEscape)
                .join(","),
        );
    }
    return lines.join("\n") + "\n";
}

function toNullableString(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    return String(value);
}

/** Coerce one raw adapter row into the generic cluster input shape. */
export function toClusterRow(raw: Record<string, unknown>, source: IClusterSource): IClusterRow {
    const { columns } = source;
    const pick = (column: string | undefined): string | null =>
        column === undefined ? null : toNullableString(raw[column]);
    const activeFlag = pick(columns.activeFlag);
    return {
        id: Number(raw[columns.id]),
        sourceKey: pick(columns.sourceKey),
        label: pick(columns.label),
        attributeA: pick(columns.attributeA),
        attributeB: pick(columns.attributeB),
        unit: pick(columns.unit),
        // No activeFlag column configured -> every row counts as active.
        active:
            columns.activeFlag === undefined
                ? true
                : (activeFlag ?? "").trim().toUpperCase() ===
                  (source.activeValue ?? "").trim().toUpperCase(),
    };
}

/** Fetch ALL rows (active and inactive) via paged read-only SELECTs. */
export async function fetchClusterRows(
    adapter: Adapter,
    source: IClusterSource,
): Promise<IClusterRow[]> {
    const rows: IClusterRow[] = [];
    for (let skip = 0; ; skip += CLUSTER_PAGE_SIZE) {
        const page = await adapter.pageAll(source.query, skip, CLUSTER_PAGE_SIZE);
        rows.push(...page.map((raw) => toClusterRow(raw, source)));
        if (page.length < CLUSTER_PAGE_SIZE) break;
    }
    return rows;
}

/**
 * Run the full dry run: fetch, cluster, write
 * `<reportDir>/<task.reportBaseName>-<runId>.csv`. Returns the task status
 * plus the full result for callers that inspect clusters directly.
 */
export async function runClustering(
    adapter: Adapter,
    rules: IClusterRulesModule,
    reportDir: string,
    runId: string = buildRunId(),
): Promise<{ status: IClusterRunStatus; result: IClusterResult }> {
    const rows = await fetchClusterRows(adapter, rules.source);
    const result = clusterRows(rows, rules);
    await Fs.promises.mkdir(reportDir, { recursive: true });
    const reportPath = Path.join(reportDir, `${rules.task.reportBaseName}-${runId}.csv`);
    await Fs.promises.writeFile(reportPath, renderClusterCsv(result, rules.report ?? {}), "utf8");
    return {
        status: {
            totalRows: result.totalRows,
            clusterCount: result.clusters.length,
            singleMemberClusters: result.singleMemberClusters,
            reportPath,
        },
        result,
    };
}
