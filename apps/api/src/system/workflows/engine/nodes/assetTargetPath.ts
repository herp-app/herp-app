import type { IValues } from "../../../fields/BaseCollection.js";
import type { IFields } from "../../../fields/fields/index.js";
import ContentService from "../../../content/ContentService.js";
import { getFieldInstance } from "../../../fields/fields/index.js";

/**
 * @file Where the Add asset node puts its assets: a field of the record, named by the record's key,
 * or a path into document and dynamic document fields (`specificationValues.produktionsdateien`).
 * The path is resolved against the entity's schema — through a dynamic field's effective schema on
 * this very record — and must end at an asset field or a multiple of assets. A path that leads
 * nowhere fails with what is there instead: the core drops a value it has no field for without a
 * word, so a node that wrote it unchecked reported an attachment that never happened.
 */

/** The resolved target: the record keys from the top field down to the asset field. */
export interface IAssetTarget {
    segments: string[];
    /** Whether the asset field holds a list (a multiple of assets) or one asset. */
    multiple: boolean;
}

/** The parts of a field definition the walk reads. */
interface IEntry {
    fieldType?: unknown;
    name?: unknown;
    fields?: unknown;
    items?: unknown;
}

/** A field as the content schema holds it: an instance that can describe itself. */
interface IFieldInstance {
    getDefinition(): unknown;
}

/** A dynamic document field's schema source, resolved for one record (`FieldDynamicDocumentValues.prepare`). */
interface IDynamicSource {
    prepare(preparation: { values?: IValues; valuesBefore?: IValues }): Promise<{ schema: unknown } | undefined>;
}

/** How many keys an error lists before it says how many more there are. */
const LISTED_KEYS = 20;

function isObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function entriesOf(value: unknown): Record<string, IEntry> {
    return isObject(value) ? value as Record<string, IEntry> : {};
}

function listOf(keys: string[]): string {
    const shown = keys.slice(0, LISTED_KEYS).map((key) => `"${key}"`).join(", ");
    return keys.length > LISTED_KEYS ? `${shown} and ${keys.length - LISTED_KEYS} more` : shown;
}

/** The value at `segments` below `values`, or undefined where the path is not there yet. */
export function valueAt(values: unknown, segments: string[]): unknown {
    let current = values;
    for (const segment of segments) {
        if (!isObject(current)) { return undefined; }
        current = current[segment];
    }
    return current;
}

/** The asset field an entry is, or undefined when it is something else. */
function assetLeaf(entry: IEntry): { multiple: boolean } | undefined {
    if (entry.fieldType === "asset") { return { multiple: false }; }
    if (entry.fieldType === "multiple" && isObject(entry.items) && entry.items.fieldType === "asset") { return { multiple: true }; }
    return undefined;
}

/**
 * Resolves `path` on a record of `bundle`/`entity`. `record` loads the record's stored values; it is
 * only called when the path goes through a dynamic document field, whose entries depend on the
 * record it sits on.
 */
export async function resolveAssetTarget(args: {
    bundle: string;
    entity: string;
    path: string;
    record: () => Promise<IValues | undefined>;
}): Promise<IAssetTarget> {
    const { bundle, entity, path } = args;
    const segments = path.split(".").map((segment) => segment.trim());
    if (segments.some((segment) => segment.length === 0)) {
        throw new Error(`Target field "${path}" is not a field path — name the record's field, or a path such as "specificationValues.files"`);
    }

    const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
    const instances = (schema?.fields ?? {}) as unknown as Record<string, IFieldInstance>;
    let entries: Record<string, IEntry> = Object.fromEntries(
        Object.entries(instances).map(([key, instance]) => [key, instance.getDefinition() as IEntry]),
    );
    let fromInstances = true;
    let where = `${bundle}/${entity}`;

    for (let index = 0; index < segments.length; index++) {
        const key = segments[index];
        const reached = segments.slice(0, index + 1).join(".");
        const entry = entries[key];
        if (!entry) {
            // The field's NAME is what a designer shows; the record stores it under the entity's key.
            const named = fromInstances ? Object.entries(entries).find(([, candidate]) => candidate.name === key)?.[0] : undefined;
            if (named) {
                const corrected = [...segments.slice(0, index), named, ...segments.slice(index + 1)].join(".");
                throw new Error(`Target field "${path}": "${key}" is the name of the field the record stores under "${named}" — write "${corrected}"`);
            }
            throw new Error(`Target field "${path}": ${where} has no field "${key}". It has ${listOf(Object.keys(entries))}`);
        }

        if (index === segments.length - 1) {
            const leaf = assetLeaf(entry);
            if (!leaf) {
                throw new Error(`Target field "${path}" is a ${String(entry.fieldType)} field — assets go into an asset field or a multiple of assets`);
            }
            return { segments, multiple: leaf.multiple };
        }

        if (entry.fieldType === "document") {
            entries = entriesOf(entry.fields);
        } else if (entry.fieldType === "dynamicDocumentValues") {
            // The entries come from another record (e.g. the product a variant belongs to) and
            // what that one inherits — resolved by the field itself, as on every write.
            const field = (fromInstances ? instances[key] : getFieldInstance(entry as IFields)) as unknown as IDynamicSource;
            const record = await args.record();
            if (!record) { throw new Error(`Target field "${path}": the record to attach to was not found`); }
            const levelValues = valueAt(record, segments.slice(0, index));
            const values = isObject(levelValues) ? levelValues as IValues : undefined;
            const prepared = await field.prepare({ values, valuesBefore: values });
            if (!prepared) {
                throw new Error(`Target field "${path}": "${reached}" takes its fields from a record this one does not name yet`);
            }
            entries = entriesOf(prepared.schema);
        } else {
            throw new Error(`Target field "${path}": "${reached}" is a ${String(entry.fieldType)} field — a path goes only into document fields`);
        }
        fromInstances = false;
        where = `"${reached}"`;
    }
    // Unreachable: the loop returns at the last segment.
    throw new Error(`Target field "${path}" is empty`);
}
