import type { BulkOperationKey, IBulkDryRunChange, IBulkFieldOperation } from "herp-types";
import { BULK_OPERATIONS } from "herp-types";
import _ from "lodash";
import type { IField } from "../fields/Field.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { ISchema } from "../schemas/ISchema.js";
import ValidationError from "../schemas/ValidationError.js";
import { getHid } from "../utils/helper.js";
import { BULK_PATH_DELIMITER } from "./BulkOperationFormSchema.js";

/**
 * @file Pure value arithmetic of the bulk operations — no schema, no database.
 * Validation of the result stays with `Schema.build` / `Field.validate`, so
 * an applier only has to produce the value a form would have sent. A field and
 * an operation are looked up by own keys only, so a name like `__proto__` or
 * `toString` is never taken for a JavaScript built-in.
 */

/** Identity of a multiple's item for add/remove: hids compare by hid string,
 *  everything else by structure. */
function itemKey(item: unknown): string {
    const hid = getHid(item);
    if (hid) { return hid; }
    return typeof item === "string" ? item : JSON.stringify(item);
}

function asText(value: unknown): string {
    if (value === undefined || value === null) { return ""; }
    return typeof value === "string" ? value : String(value);
}

function asArray(value: unknown): unknown[] {
    if (value === undefined || value === null) { return []; }
    return Array.isArray(value) ? value : [value];
}

/**
 * The new value of one field after `operation` with `operand` — `previous`
 * is the record's current value at that path. `null` is the platform's
 * "reset this field" on update (see Field.validate), which is what `clear`
 * produces.
 */
export function applyBulkOperation(field: IField, operation: BulkOperationKey, previous: unknown, operand: unknown): unknown {
    switch (operation) {
        case "set":
            if (operand === undefined) {
                throw new ValidationError({ path: field.name.split(BULK_PATH_DELIMITER), message: "A value is required", errorText: "A value is required" });
            }
            return operand;
        case "clear":
            return null;
        case "append":
            return asText(previous) + asText(operand);
        case "prepend":
            return asText(operand) + asText(previous);
        case "addItems": {
            const current = asArray(previous);
            const present = new Set(current.map(itemKey));
            const additions = asArray(operand).filter(item => !present.has(itemKey(item)));
            return [...current, ...additions];
        }
        case "removeItems": {
            const removals = new Set(asArray(operand).map(itemKey));
            return asArray(previous).filter(item => !removals.has(itemKey(item)));
        }
        default: {
            const key: never = operation;
            throw new Error(`Unknown bulk operation ${String(key)}`);
        }
    }
}

/** Resolve the field definition at a delimited path of a schema definition
 *  (descending through `fields` of documents / composites). */
export function resolveFieldAtPath(definition: ISchema, path: string[]): IField | undefined {
    let fields: ISchema | undefined = definition;
    let field: IField | undefined;
    for (const segment of path) {
        field = fields && Object.prototype.hasOwnProperty.call(fields, segment) ? fields[segment] : undefined;
        if (!field) { return undefined; }
        fields = (field as IField & { fields?: ISchema }).fields;
    }
    return field;
}

export interface BulkPatch {
    /** Top-level field values to send as the update payload. A nested path is
     *  sent as its whole top-level value with the sub-field replaced, so the
     *  result does not depend on a container's merge semantics. */
    patch: IValues;
    /** Per touched field path (delimited), the before/after pair. */
    changes: Record<string, IBulkDryRunChange>;
}

/**
 * The update payload for one record: every operation applied against the
 * record's current values. Throws a ValidationError naming the field when an
 * operation is not applicable (unknown path, unknown operation).
 */
export function computeBulkPatch(definition: ISchema, current: IValues, operations: IBulkFieldOperation[]): BulkPatch {
    // Work on a copy so later operations see earlier ones on the same path.
    const working: IValues = _.cloneDeep(current);
    const changes: Record<string, IBulkDryRunChange> = {};
    const touchedTopLevel = new Set<string>();

    for (const operation of operations) {
        const path = operation.field.split(BULK_PATH_DELIMITER).filter(Boolean);
        const field = resolveFieldAtPath(definition, path);
        if (path.length === 0 || !field) {
            throw new ValidationError({ path, message: "Unknown field", errorText: "Unknown field" });
        }
        if (!Object.prototype.hasOwnProperty.call(BULK_OPERATIONS, operation.operation)) {
            throw new ValidationError({ path, message: "Unknown operation", errorText: "Unknown operation" });
        }

        const before = _.get(working, path);
        const after = applyBulkOperation({ ...field, name: operation.field }, operation.operation, before, operation.value);

        if (path.length === 1) {
            working[path[0]] = after;
        } else {
            // Ensure the container exists, then replace the leaf. A `null`
            // leaf below a container is kept as null: the container's own
            // validation decides whether an empty component is legal.
            _.set(working, path, after);
        }
        touchedTopLevel.add(path[0]);
        changes[operation.field] = {
            before: changes[operation.field]?.before ?? _.get(current, path),
            after,
        };
    }

    const patch: IValues = { _hid: current._hid };
    for (const key of touchedTopLevel) {
        patch[key] = working[key];
    }
    return { patch, changes };
}
