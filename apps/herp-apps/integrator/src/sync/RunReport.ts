import Fs from "node:fs";
import Path from "node:path";

/**
 * @file The run report of a sync run: the unresolved events of every table (and the records
 * `deleteMissing` deleted), written as one CSV per table at the end of the run.
 */

/** One line of a per-run report CSV. */
export interface IReportEntry {
    /** ISO timestamp the entry was recorded at. */
    timestamp: string;
    /** SyncTable name the entry belongs to. */
    table: string;
    direction: "toHerp" | "toTable";
    /** The row's sync key (source id / herp key / group key). */
    rowId: string;
    /**
     * Event kind. Engine-recorded kinds: `resolveFallback`, `mandatoryMiss`,
     * `unmappableUnit`, `invalidAmount`, `parentMiss`, `deleteMissing` (a record
     * deleted because its row is gone) and `deleteMissingSkipped` (why a run
     * deleted nothing). Custom `valueFnc` code may use any kind (conventionally `custom`).
     */
    kind: string;
    /** The herp field / source column concerned, if any. */
    field?: string;
    /** The offending value, if any. */
    value?: unknown;
    message: string;
}

/**
 * Narrow, pre-scoped writer handle passed into transformers and custom
 * `valueFnc` code (as third argument): table, direction and rowId are already
 * bound, callers only describe the event.
 */
export interface IReportSink {
    add(entry: { kind: string; field?: string; value?: unknown; message: string }): void;
}

/** Timestamp-based run id, filesystem-safe (`2026-08-26T10-15-30-123Z`). */
export function buildRunId(date: Date = new Date()): string {
    return date.toISOString().replace(/[:.]/g, "-");
}

const CSV_HEADER = ["timestamp", "table", "direction", "rowId", "kind", "field", "value", "message", "count"];

/** Escape one CSV cell (quotes on `",\n\r;`). Shared with the cluster report. */
export function csvEscape(value: unknown): string {
    const s =
        value === undefined || value === null
            ? ""
            : typeof value === "object"
              ? JSON.stringify(value)
              : String(value);
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Retention cap: at most this many entries are kept in memory per table.
 * A pathological run (every row of a million-row table falling back) must
 * not hold millions of report rows — further entries are only counted and
 * surfaced as `droppedRows` in {@link RunReport.write}'s result plus a
 * `reportTruncated` footer row in the CSV.
 */
export const MAX_ENTRIES_PER_TABLE = 10_000;

/** One written report file: path, kept row count, rows dropped by the cap. */
export interface IWrittenReport {
    table: string;
    path: string;
    rows: number;
    droppedRows: number;
}

/**
 * Per-run report collector. The engine records every unresolved event
 * (resolve/resolveMultiple fallback hits, mandatory-miss skips, unmappable
 * measure units) and custom `valueFnc` code can add its own rows. At run end
 * {@link write} produces one `<syncName>-<runId>.csv` per table that has rows.
 */
export default class RunReport {
    public readonly runId: string;
    private _entries: IReportEntry[] = [];
    private _countByTable = new Map<string, number>();
    private _droppedByTable = new Map<string, number>();
    // Identical events (same table/direction/kind/field/value/message) collapse
    // into ONE entry with a count — a value that fails on thousands of rows is
    // one line of signal, not a flood that eats the retention cap. rowId keeps
    // the first occurrence as the sample.
    private _byDedupeKey = new Map<string, IReportEntry & { count: number }>();

    constructor(runId: string = buildRunId()) {
        this.runId = runId;
    }

    public add(entry: Omit<IReportEntry, "timestamp">): void {
        const dedupeKey = [entry.table, entry.direction, entry.kind, entry.field ?? "", JSON.stringify(entry.value ?? null), entry.message].join("");
        const existing = this._byDedupeKey.get(dedupeKey);
        if (existing) {
            existing.count++;
            return;
        }

        const count = this._countByTable.get(entry.table) ?? 0;
        if (count >= MAX_ENTRIES_PER_TABLE) {
            this._droppedByTable.set(entry.table, (this._droppedByTable.get(entry.table) ?? 0) + 1);
            return;
        }
        this._countByTable.set(entry.table, count + 1);
        const stored = { timestamp: new Date().toISOString(), ...entry, count: 1 };
        this._byDedupeKey.set(dedupeKey, stored);
        this._entries.push(stored);
    }

    /** A sink with table / direction / rowId pre-bound, for per-row use. */
    public scoped(table: string, direction: "toHerp" | "toTable", rowId: string): IReportSink {
        return {
            add: (entry) => this.add({ table, direction, rowId, ...entry }),
        };
    }

    /**
     * Write one CSV per table that collected entries into `dir`
     * (created if missing). Returns path + row counts per written file;
     * a table that hit the retention cap gets a final `reportTruncated`
     * row naming the number of dropped entries.
     */
    public async write(dir: string): Promise<IWrittenReport[]> {
        const byTable = new Map<string, IReportEntry[]>();
        for (const entry of this._entries) {
            const list = byTable.get(entry.table) ?? [];
            list.push(entry);
            byTable.set(entry.table, list);
        }
        if (byTable.size === 0) return [];

        await Fs.promises.mkdir(dir, { recursive: true });
        const written: IWrittenReport[] = [];
        for (const [table, entries] of byTable) {
            const file = Path.join(dir, `${table}-${this.runId}.csv`);
            const lines = [CSV_HEADER.join(",")];
            for (const e of entries) {
                lines.push(
                    [e.timestamp, e.table, e.direction, e.rowId, e.kind, e.field, e.value, e.message, (e as IReportEntry & { count?: number }).count ?? 1]
                        .map(csvEscape)
                        .join(","),
                );
            }
            const droppedRows = this._droppedByTable.get(table) ?? 0;
            if (droppedRows > 0) {
                lines.push(
                    [
                        new Date().toISOString(),
                        table,
                        "",
                        "",
                        "reportTruncated",
                        "",
                        droppedRows,
                        `report capped at ${MAX_ENTRIES_PER_TABLE} rows per table — ${droppedRows} further entries were dropped`,
                    ]
                        .map(csvEscape)
                        .join(","),
                );
            }
            await Fs.promises.writeFile(file, lines.join("\n") + "\n", "utf8");
            written.push({ table, path: file, rows: entries.length, droppedRows });
        }
        return written;
    }
}
