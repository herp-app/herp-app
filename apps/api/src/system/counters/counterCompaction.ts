import type { ICounterCompactionResult, ICounterCompactionTarget } from "herp-types";
import type Field from "../fields/Field.js";
import type Schema from "../schemas/Schema.js";
import type { IFieldWithSubFields } from "../schemas/ISchema.js";
import _ from "lodash";
import { parse } from "herp-expressions";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import ContentService from "../content/ContentService.js";
import Resolver from "../resolver/Resolver.js";
import DataError from "../systemLogMessages/DataError.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import CounterService from "./CounterService.js";
import { counterNamesOf } from "./counterDraws.js";

/**
 * @file Compaction of a weight counter (`kind: weight`, e.g. kanban weights): every record that
 * holds a weight drawn from the counter is renumbered densely from 1 in its current order, and the
 * counter is set to the highest stored weight, so the numbers shrink again. Written directly to
 * the database — no versions, events, workflow triggers or search updates: weights are ordering
 * metadata, not content anyone edits.
 */

/** Writes per bulk request. */
const BATCH_SIZE = 1000;

/** A field somewhere in a content schema, with its dotted path and whether it sits in an array. */
interface IFieldAt {
    path: string;
    field: Field;
    inEntries: boolean;
}

/** Every field of a schema, containers walked: keyed ones (document, block) and entry ones (multiple, keyValue). */
function fieldsOf(schema: Schema, basePath: Array<string> = [], inEntries = false, depth = 0): Array<IFieldAt> {
    const found: Array<IFieldAt> = [];
    if (depth > 6) { return found; }
    for (const [name, field] of Object.entries(schema.fields)) {
        const fieldType = (field.constructor as { fieldType?: string }).fieldType;
        const path = [...basePath, name];
        found.push({ path: path.join("."), field, inEntries });
        const container = field as unknown as Partial<IFieldWithSubFields>;
        if (typeof container.getSubSchema !== "function") { continue; }
        const entries = fieldType === "multiple" || fieldType === "keyValue";
        found.push(...fieldsOf(container.getSubSchema(), path, inEntries || entries, depth + 1));
    }
    return found;
}

/** The counters a field draws from: a serial's format or a number field's string default. */
function countersOf(field: Field): { kind: "serial" | "weight"; names: Array<string> } | undefined {
    const fieldType = (field.constructor as { fieldType?: string }).fieldType;
    const definition = field.getDefinition() as { format?: unknown; defaultValue?: unknown };
    if (fieldType === "serial" && typeof definition.format === "string") {
        return { kind: "serial", names: counterNamesOf(parse(definition.format)) };
    }
    if (fieldType === "number" && typeof definition.defaultValue === "string") {
        return { kind: "weight", names: counterNamesOf(parse(definition.defaultValue)) };
    }
    return undefined;
}

/** A stored record as far as the renumbering needs it. */
interface IWeightedRecord {
    _id: unknown;
    weight?: number;
    createdAt: number;
}

/** Current order: records without a weight first (oldest first), then by weight, ties by age and id. */
function inCurrentOrder(a: IWeightedRecord, b: IWeightedRecord): number {
    if ((a.weight === undefined) !== (b.weight === undefined)) { return a.weight === undefined ? -1 : 1; }
    if (a.weight !== undefined && b.weight !== undefined && a.weight !== b.weight) { return a.weight - b.weight; }
    if (a.createdAt !== b.createdAt) { return a.createdAt - b.createdAt; }
    return String(a._id).localeCompare(String(b._id));
}

/**
 * Renumbers every weight drawn from `name` densely from 1 and sets the counter to the highest
 * stored weight. See the file comment.
 *
 * @throws DataError when the counter is no weight counter, a serial format uses it, or no field draws from it
 */
export async function compactWeightCounter(name: string): Promise<ICounterCompactionResult> {
    const counters = CounterService.getInstance();
    const definition = await counters.getDefinition(name);
    if (definition?.kind !== "weight") {
        throw new DataError({
            message: `Counter "${name}" is no weight counter — only a counter defined with "kind: weight" (counters/${name}.counter.yml) is renumbered; identifiers never are.`,
            readableOnUi: true,
        });
    }

    const targets: Array<{ collection: string; path: string }> = [];
    for (const schema of ContentService.getInstance().getContentSchemas()) {
        for (const { path, field, inEntries } of fieldsOf(schema)) {
            const used = countersOf(field);
            if (!used?.names.includes(name)) { continue; }
            const collection = ContentService.getInstance().getCollectionName(schema);
            if (used.kind === "serial") {
                throw new DataError({
                    message: `Counter "${name}" is used by the serial field "${collection}.${path}" — a counter that numbers identifiers is never renumbered.`,
                    readableOnUi: true,
                });
            }
            if (inEntries) { continue; } // a weight inside a list orders nothing across records
            targets.push({ collection, path });
        }
    }
    if (targets.length === 0) {
        throw new DataError({ message: `No number field draws its default from counter "${name}" — nothing to renumber.`, readableOnUi: true });
    }

    const before = await counters.peek(name);
    const db = MongoAdapter.getInstance().getNativeDb();
    const result: Array<ICounterCompactionTarget> = [];
    let highest = 0;

    for (const { collection, path } of targets) {
        const stored = await db.collection(collection)
            .find({}, { projection: { _id: 1, createdAt: 1, [path]: 1 } })
            .toArray();
        const records: Array<IWeightedRecord> = stored.map((document) => {
            const weight = _.get(document, path);
            const createdAt = document.createdAt instanceof Date ? document.createdAt.getTime() : Number.MAX_SAFE_INTEGER;
            return { _id: document._id, weight: typeof weight === "number" && Number.isFinite(weight) ? weight : undefined, createdAt };
        }).sort(inCurrentOrder);

        // Two passes keep the unique index on the weight satisfied at every step: first every
        // record moves to its new value negated (distinct from every positive weight still
        // stored), then to the value itself.
        for (const sign of [-1, 1]) {
            for (const [batchIndex, batch] of _.chunk(records, BATCH_SIZE).entries()) {
                const offset = batchIndex * BATCH_SIZE;
                await db.collection(collection).bulkWrite(batch.map((record, index) => ({
                    updateOne: { filter: { _id: record._id }, update: { $set: { [path]: sign * (offset + index + 1) } } },
                })), { ordered: false });
            }
        }

        const [top] = await db.collection(collection).aggregate<{ max?: number }>([
            { $group: { _id: null, max: { $max: `$${path}` } } },
        ]).toArray();
        highest = Math.max(highest, typeof top?.max === "number" ? top.max : 0);
        result.push({ collection, path, records: records.length });
    }

    // The highest weight actually stored: a record created while the run was going keeps the
    // value it drew, and the counter must stay above it.
    await counters.set(name, highest);
    Resolver.clearCache();

    const summary = result.map((target) => `${target.collection}.${target.path}: ${target.records}`).join(", ");
    SystemLogMessageService.getInstance().log({
        message: `Counter "${name}" compacted: ${summary}; counter ${before} → ${highest}.`
            + (highest > Math.max(...result.map((target) => target.records)) ? " A record was created during the run and kept its weight — run it again to compact that one too." : ""),
        variant: "info",
        source: "server",
        category: "administration",
    });
    return { name, before, after: highest, targets: result };
}
