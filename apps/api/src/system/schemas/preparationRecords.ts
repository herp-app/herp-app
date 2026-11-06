import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { RecordReader } from "./ISchema.js";
import type SchemaBase from "./SchemaBase.js";
import { parseContentHid } from "herp-types";
import HerpId from "../utils/idProvider/IdProvider.js";
import NotFoundError from "../systemLogMessages/NotFoundError.js";

/**
 * @file Loading the record a write's preparation pass follows (a serial's `{{context(record:…)}}`, a
 * dynamic document's schema source and the schema it inherits): one place that decides how such a
 * load reads. It loads by the hid the record stores (the caller found it with
 * storedReferences.followedReference). With a reader (IPrepareOptions.readRecord, a serial's record
 * path) it answers what the writer reads of it, so a write cannot copy a value of a record its writer
 * may not read into the record it writes, and says whether that read withholds something the record
 * stores (a record they may not read, a value their roles hide), without the withheld values: a write
 * to a stored record then leaves its serial missing instead of a stand-in. Without one it reads with
 * system context. Server code's own writes do so, and so do a dynamic document's source and parent,
 * so a stored record keeps its schema and values.
 */

/** A record the preparation pass loaded, as the writer reads it. */
export interface IPreparationRecord {
    /** What the writer reads of the record: the stored values, their read rules applied. */
    readonly values: IValues;
    /** The record's fields, as definitions: which of its values are references, and of which type. */
    fieldOf(name: string): IField | undefined;
    /** The record's schema (e.g. a dynamic document schema's inheritance declaration). */
    readonly schema: SchemaBase | undefined;
    /**
     * Whether the writer's read withholds the value at `path` (segments from the record's root): the
     * record stores one there, what the writer reads of it has none. It says only that, never the
     * value. Always false with system context, and for a value the record does not store.
     */
    withholds(path: ReadonlyArray<string>): boolean;
}

/** A record that exists but the writer may not read: the pass learns that, and nothing of the record. */
export interface IWithheldRecord {
    readonly withheld: true;
}

/** Whether a load answered a record the writer may not read. */
export function isWithheld(load: IPreparationRecord | IWithheldRecord | undefined): load is IWithheldRecord {
    return load !== undefined && (load as Partial<IWithheldRecord>).withheld === true;
}

/** The value at `path` below `values`, undefined when a step is missing or no object. */
function valueAt(values: unknown, path: ReadonlyArray<string>): unknown {
    let current = values;
    for (const segment of path) {
        if (current === null || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, segment)) {
            return undefined;
        }
        current = (current as Record<string, unknown>)[segment];
    }
    return current;
}

/**
 * Loads the content record `hid` names, as `readRecord` (the writer) reads it, or with system context
 * when there is no reader (server code writing its own records). Undefined when there is no such
 * record or when `hid` names no content record — the pass treats both as a reference to nothing. A
 * record the writer may not read answers `IWithheldRecord`. Any other failure (an unreachable
 * database) is thrown, for the caller to decide.
 */
export function loadPreparationRecord(hid: string): Promise<IPreparationRecord | undefined>;
export function loadPreparationRecord(hid: string, readRecord: RecordReader | undefined): Promise<IPreparationRecord | IWithheldRecord | undefined>;
export async function loadPreparationRecord(hid: string, readRecord?: RecordReader): Promise<IPreparationRecord | IWithheldRecord | undefined> {
    if (!parseContentHid(hid)) {
        return undefined;
    }
    // Imported lazily: ContentService pulls in the schema and field stack, whose fields import this
    // module, so a static import would close a cycle.
    const { default: ContentService } = await import("../content/ContentService.js");
    let content;
    try {
        content = await ContentService.getInstance().getByHerpId(new HerpId(hid));
    } catch (error) {
        if (error instanceof NotFoundError) {
            return undefined;
        }
        throw error;
    }
    if (!content?.values) {
        return undefined;
    }
    const stored = content.values as IValues;
    const values = readRecord ? readRecord(hid, stored) : stored;
    if (!values) {
        return { withheld: true };
    }
    const schema = content.schema as SchemaBase | undefined;
    return {
        values,
        schema,
        fieldOf: (name) => schema?.fields?.[name]?.getDefinition(),
        withholds: (path) => valueAt(stored, path) !== undefined && valueAt(values, path) === undefined,
    };
}
