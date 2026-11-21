import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { FieldPath, IFieldWithSubFields, ISchema, ISchemaValidationOptions } from "./ISchema.js";
import { hidOf, isOfType } from "../utils/helper.js";
import BaseCollection from "../fields/BaseCollection.js";
import Field from "../fields/Field.js";
import Resolver from "../resolver/Resolver.js";
import SchemaBase from "./SchemaBase.js";
import _ from 'lodash';
import { resolveLabelTemplate } from "../labels/referenceLabelTemplate.js";
import { defaultLabelOf } from "herp-types/utils";
import { FIELD_TYPE_ROOT, hidType, isHid, typeFamilyOf } from "herp-types";
import Schema from "./Schema.js";
import ValidationError from "./ValidationError.js";
import { isWalkable, MAX_VALUE_DEPTH, withValueAt } from "../utils/valuePaths.js";
import { isFieldDefinition, isReferenceFieldType, storedReference } from "../fields/storedReferences.js";

/**
 * @file Schema utilities: walking the fields of a schema and the values of a collection (through
 * documents, lists and keyValues, also nested in each other, see eachFieldValueDeep; the
 * references among them, where they sit — in a list, as a block's choice — see eachReferenceValue,
 * a record with its populated references back to hids, see referencesAsHids, and with every
 * reference as the hid it is stored under, see referencesAsStored), partial schemas, populating
 * references by path and by level (with their labels), populating schema widgets and finding a field
 * by path. Populate follows references only: a hid held by any other field is data. A populated
 * record carries the hid it was resolved under, its address, never the one it declares itself (see
 * asResolved), and is the output's own copy, never the live record's or field's values. By level,
 * the walk goes level by level and a record is expanded at every place that names it; only a real
 * cycle and the bounds stop it: the first expansion of a record in a run is free, expanding it again
 * is paid with the records it places, in number and in UTF-8 bytes, out of the budgets of the run,
 * the records taking the smallest part of either budget first, and a hub is never expanded again.
 * A field's own shape and its widgets are paid the same way when the field is walked again, a walk
 * of its shape alone from a budget of its own; without maxLevel a field walked again gets its shape
 * alone, free only in the root's own shape that boot builds in full (see populateByLevel). By path,
 * the walk goes path part by path part with the same budgets, and a hid is expanded for free once
 * per asked path below it (see populateByPath); a path names a reference by its fields, without
 * list indexes and keyValue keys, or with the keys of its keyValues for one entry
 * (`prices.de.unit`). A run can take a share of the budgets: a content list page gives each row its
 * part (see ReexpansionBudget). Both walk in the schema's field
 * order and sorted keys, in one total order, never in the order the keys were stored in or the
 * paths were asked in, and never place a record (a field's widget included) deeper than
 * MAX_VALUE_DEPTH (that place keeps its hid), also where the output is merged one level down into
 * an answer (depthOffset). Exclusions can name paths of a record of a type
 * wherever it is placed (see PopulateExclusionsByType).
 */

/**
 * Whether a field type names another record by its hid: the references and the asset slot (see
 * storedReferences). A hid-shaped string in any other field is data, and populate leaves it as it is.
 */
export { isReferenceFieldType };

/** A value of a record that names another record (see isReferenceFieldType), as eachReferenceValue finds it. */
export interface IReferenceValue {
    /** Where it sits: list items by index, keyValue entries by key. */
    readonly path: FieldPath;
    /** Its field definition; for an item of a list of references, the list's items field. */
    readonly field: IField;
    /** The hid, or the record once populated. */
    readonly value: unknown;
    /** An item of a list of references or an entry of a keyValue of references, one of several. */
    readonly entry: boolean;
    /** Below an item of a list or an entry of a keyValue of anything else (`rows.0.article`). */
    readonly inList: boolean;
    /** The alternative a block chose (`content.image`): the block holds nothing else. */
    readonly choice: boolean;
}

/**
 * Hands every reference in `values` to `visit`, found by the field definitions of `schema` wherever
 * it sits: in documents and blocks, in the items of lists and the entries of keyValues, at any
 * depth, in the order of the schema's fields. A reference's value is not walked into: populated,
 * it is a record of its own type. Values without a field (`_hid`, `_label`) are skipped.
 */
export function eachReferenceValue(schema: SchemaBase, values: IValues, visit: (reference: IReferenceValue) => void): void {
    const visitField = (field: IField, value: unknown, path: FieldPath, inList: boolean, depth: number, choice: boolean = false): void => {
        if (value === undefined || value === null || depth > MAX_VALUE_DEPTH) {
            return;
        }
        if (isReferenceFieldType(field.fieldType)) {
            // A list held by the reference itself (an older referenceMultiple value) is one of several, too.
            if (Array.isArray(value)) {
                value.forEach((item, index) => visit({ path: [...path, String(index)], field, value: item, entry: true, inList, choice: false }));
            } else {
                visit({ path, field, value, entry: false, inList, choice });
            }
            return;
        }
        const items = isFieldDefinition(field.items) ? field.items : undefined;
        if (items && Array.isArray(value)) {
            value.forEach((item, index) => visitEntry(items, item, [...path, String(index)], inList, depth));
            return;
        }
        if (items && field.fieldType === "keyValue" && isWalkable(value) && !Array.isArray(value)) {
            for (const [key, item] of Object.entries(value)) {
                visitEntry(items, item, [...path, key], inList, depth);
            }
            return;
        }
        if (isWalkable(field.fields) && isWalkable(value) && !Array.isArray(value)) {
            // A block holds one of its fields, the alternative it chose; a document all of them.
            const chooses = field.fieldType === "block";
            for (const [name, child] of Object.entries(field.fields)) {
                if (isFieldDefinition(child) && Object.prototype.hasOwnProperty.call(value, name)) {
                    visitField(child, value[name], [...path, name], inList, depth + 1, chooses);
                }
            }
        }
    };
    /** An item of a list or an entry of a keyValue: a reference itself, or a value whose references sit below it. */
    const visitEntry = (items: IField, item: unknown, path: FieldPath, inList: boolean, depth: number): void => {
        if (isReferenceFieldType(items.fieldType)) {
            if (item !== undefined && item !== null) {
                visit({ path, field: items, value: item, entry: true, inList, choice: false });
            }
            return;
        }
        visitField(items, item, path, true, depth + 1);
    };

    for (const [name, field] of Object.entries(schema.getDefinition())) {
        if (isFieldDefinition(field) && Object.prototype.hasOwnProperty.call(values, name)) {
            visitField(field, values[name], [name], false, 0);
        }
    }
}

/**
 * `values` with every populated reference (a value carrying `_hid`, wherever the schema holds a
 * reference, see eachReferenceValue) back to its hid: the record as it is stored. A record filter
 * judges a record this way, and a write payload is reduced to it before its permission mask and
 * its build, so a populated reference is judged and validated exactly as its hid would be. (It is
 * not what keeps a client's copy out of the Resolver cache: the reference fields stage a populated
 * record only for server code's own builds, see ISchemaValidationOptions.primeResolver.)
 * Copy-on-write: comes back as is when nothing is populated, and is never mutated.
 */
export function referencesAsHids<T extends IValues>(schema: SchemaBase, values: T): T {
    if (!isWalkable(values) || Array.isArray(values)) {
        return values;
    }
    let stored = values;
    eachReferenceValue(schema, values, (reference) => {
        if (isOfType<IValues>(reference.value, "_hid")) {
            stored = withValueAt(stored, reference.path, hidOf(reference.value)) as T;
        }
    });
    return stored;
}

/**
 * `values` with every reference (see eachReferenceValue) as the hid its field stores it under (see
 * storedReference): a single reference as its declared type with the given id, a populated record
 * as its hid. A write's preparation pass gets the payload this way, so whatever it follows (a
 * serial's record context, a dynamic document's schema source) is the record the stored value
 * names, never one of another type the payload names. A value without an id is left for the
 * field's own validation.
 *
 * @throws ValidationError at the value's path when it names a type its field does not take: a
 *   referenceMultiple of a type it does not list, an asset slot or a backwards reference holding a
 *   record of another type.
 * Copy-on-write: comes back as is when every reference already is its stored hid, never mutated.
 */
export function referencesAsStored<T extends IValues>(schema: SchemaBase, values: T): T {
    if (!isWalkable(values) || Array.isArray(values)) {
        return values;
    }
    let stored = values;
    eachReferenceValue(schema, values, (reference) => {
        const taken = storedReference(reference.field, reference.value);
        if (taken.refused !== undefined) {
            throw new ValidationError({ path: [...reference.path], message: taken.refused });
        }
        if (taken.hid !== undefined && taken.hid !== reference.value) {
            stored = withValueAt(stored, reference.path, taken.hid) as T;
        }
    });
    return stored;
}

/**
 * Runs through each field inside a schema and puts the field as argument in a given function. Deep means through the complete hierarchical field tree.
 *
 * @export
 */
export function eachFieldDeep (schema: SchemaBase, adjuster: (path: FieldPath, fieldName: string, field: IField, schemaPath: FieldPath ) => void) {

    const schemaDefinition = schema.getDefinition();

    const runner = (schemaInRun: ISchema, chain: FieldPath, schemaChain: FieldPath, addField: boolean = true) => {
        for (const [fieldName, field] of Object.entries(schemaInRun)) {
            if (addField) {
                adjuster([...chain, fieldName], fieldName, field, [...schemaChain, fieldName]);
            }
                
            if (field.hasOwnProperty("fields")) {
                runner(field.fields as ISchema, addField ? [...chain, fieldName] : chain, addField ? [...schemaChain, fieldName, "fields"] : [...schemaChain, "fields"]);
            }

            if (field.hasOwnProperty("items")) {
                runner({items: field.items} as ISchema, addField ? [...chain, fieldName] : chain, addField ? [...schemaChain, fieldName, "items"] : schemaChain, false);
            }
        }
    };
    
    runner(schemaDefinition, [], []);
}

/**
 * The schemas that hold the items field of a multiple and of a keyValue. Walked with the values of a
 * list or a keyValue, each of their keys is an entry, and its field is `items`.
 */
const ITEMS_SCHEMAS: ReadonlySet<string> = new Set(["Field__multiple__items", "Field__keyValue__items"]);

/**
 * Hands every value of a collection to `adjuster`, with its path and its field definition: through
 * documents, the items of lists and the entries of keyValues, at any depth. A list or a keyValue
 * whose items are a list or a keyValue again (a list of keyValues, a keyValue of keyValues) is
 * walked by its items field too, so each entry gets that field. A value's field is looked up by an
 * own key of the schema's fields only: a key named like an Object.prototype member (toString,
 * valueOf, constructor) is an entry like any other, never the inherited member.
 */
export function eachFieldValueDeep (baseCollection: BaseCollection, adjuster: (path: FieldPath, fieldName: string, field: IField, value: unknown) => void) {

    const runner = (values: IValues | Array<IValues>, schema: SchemaBase, chain: FieldPath) => {
        // Stored nulls are legal (keepEmptyValues) and `typeof null ===
        // "object"` — guard both the entry and the object branches below,
        // otherwise a null document/keyValue value crashes the whole walk.
        if (!values) { return; }
        for (const [fieldName, value] of Object.entries(values)) {
            const ownField = Object.prototype.hasOwnProperty.call(schema.fields, fieldName) ? schema.fields[fieldName] : undefined;
            const subDocument = ITEMS_SCHEMAS.has(String(schema.name)) ? schema.fields.items : ownField;
            if (Array.isArray(value) && subDocument && isOfType<IFieldWithSubFields>(subDocument, "getSubSchema")) {
                // handle arrays
                value.forEach((singleValue, index) => {
                    const subDocumentValue = subDocument.getSubSchema().fields.items;

                    if (Array.isArray(singleValue)  && isOfType<IFieldWithSubFields>(subDocumentValue, "getSubSchema")) {
                        // Subfield is also a multiple field

                        runner(singleValue, subDocumentValue.getSubSchema(), [...chain, fieldName, index.toString()]);

                    } else if (typeof singleValue === "object" && isOfType<IFieldWithSubFields>(subDocumentValue, "getSubSchema")) {
                        // handle subDocuments
                        runner(singleValue as IValues, subDocumentValue.getSubSchema(), [...chain, fieldName, index.toString()]);
                        
                    } else {
                        // all normal fields
                        adjuster([...chain, fieldName, index.toString()], fieldName, subDocument.getSubSchema().fields.items.getDefinition(), singleValue);
                    }
                });
                
            } else if (value !== null && typeof value === "object" && subDocument && isOfType<IFieldWithSubFields>(subDocument, "getSubSchema")) {
                // handle key value objects
                if (subDocument.getDefinition().fieldType === "keyValue") {
                    const subDocumentValue = subDocument.getSubSchema().fields.items;

                    for (const [key, singleValue] of Object.entries(value)) {
                        if (typeof singleValue === "object" && isOfType<IFieldWithSubFields>(subDocumentValue, "getSubSchema")) {
                            // handle subDocuments
                            runner(singleValue as IValues, subDocumentValue.getSubSchema(), [...chain, fieldName, key]);
                            
                        } else {
                            // all normal fields
                            adjuster([...chain, fieldName, key], fieldName, subDocument.getSubSchema().fields.items.getDefinition(), singleValue);
                        }
                    }
                }  else {
                    // handle subDocuments
                    runner(value as IValues, subDocument.getSubSchema(), [...chain, fieldName]);
                }
            } else {
                // handle normal fields
                const definition: IField = subDocument ? subDocument.getDefinition() : undefined;
                adjuster([...chain, fieldName], fieldName, definition, value);
            }
        }
    };

    runner(baseCollection.values, baseCollection.schema, []);
}

/**
 * Makes all fields of a schema optional so that partial information can be built.
 *
 * @export
 */
export function partialSchema<S extends Schema>(schema: S): S {
    let iSchema: ISchema = {};

    eachFieldDeep(schema, (path, fieldName, field, schemaPath) => {
        let newField = {
            ...field,
            optional: true,
        };

        if (newField.fieldType === "multiple") {
            newField.options = {
                ...field.options,
                min: 0,
                max: undefined,
            };
        }

        _.set(iSchema, schemaPath, newField);
    });

    // A shallow copy with fresh fields: `load` replaces every field anyway, so
    // the deep clone of the whole field tree that preceded it was wasted work.
    const partial: S = Object.assign(Object.create(Object.getPrototypeOf(schema)), schema, { _fields: {} });
    return partial.load(iSchema);
}

/**
 * Hid string check. References are stored as primitive strings of the
 * form `<TypePrefix>.<24-hex-char ObjectId>`. The prefix may include
 * underscores for compound types (Field__string, Content__bundle__entity).
 *
 * Used as a cheap sanity check before resolving — even when the schema
 * says a field is a reference, the runtime value could be empty/invalid
 * and `Resolver.resolve` would throw. The dispatch itself is schema-
 * driven (see `isReferenceField` below). Stricter than `isHid`: the type
 * prefix must start with an uppercase letter.
 */
function isHidString(value: unknown): value is string {
    return isHid(value) && /^[A-Z]/.test(value);
}

/**
 * Whether `field` is one of the reference field types whose validate()
 * produces a Hid string (or array of Hids). Replaces `value instanceof
 * ReferenceValue` — the post-refactor data shape doesn't carry runtime
 * type info on the value itself, so the schema is the source of truth.
 *
 * `fieldType` is a **static** class property on Field subclasses (e.g.
 * `FieldReference.fieldType = "reference"`), so we look it up via
 * `field.constructor.fieldType`. Instance-level `fieldType` would
 * resolve to `undefined`. The `values.fieldType` fallback covers
 * dynamically-typed field configurations.
 */
function getFieldType(field: Field | undefined): string | undefined {
    if (!field) { return undefined; }
    const ctor = (field as unknown as { constructor?: { fieldType?: string } }).constructor;
    if (ctor && typeof ctor.fieldType === "string") { return ctor.fieldType; }
    const values = (field as unknown as { values?: { fieldType?: string } }).values;
    if (values && typeof values.fieldType === "string") { return values.fieldType; }
    return undefined;
}

function isReferenceField(field: Field | undefined): boolean {
    const ft = getFieldType(field);
    return ft === "reference" || ft === "referenceMultiple" || ft === "referenceBackwards";
}

/**
 * The sub-fields of a FieldDocument or FieldBlock by name, in the order they are defined (its
 * `fields` is a Schema with its own `_fields`); undefined for any other field.
 */
function subFieldsOf(field: Field | undefined): Record<string, Field> | undefined {
    const nested = (field as unknown as { fields?: unknown } | undefined)?.fields;
    if (nested && typeof nested === "object" && "fields" in nested) {
        const subFields = (nested as { fields: unknown }).fields;
        if (subFields && typeof subFields === "object") {
            return subFields as Record<string, Field>;
        }
    }
    return undefined;
}

/**
 * Navigate from a parent Field to the Field for one of its child values.
 * Handles the four sub-schema-bearing field types:
 *
 *   - FieldDocument / FieldBlock: child fields live on `parent.fields`
 *     (a Schema). The child's name is the key.
 *   - FieldMultiple / FieldKeyValue: every child shares the same
 *     `items` field inside `parent._itemsSchema`. The key (array index
 *     or object key) is irrelevant — both map to the same Field.
 *
 * Returns `undefined` for primitive fields or when the navigation isn't
 * representable (which simply means "don't recurse into a typed sub-
 * schema here" — the walk continues as opaque object/array).
 */
function getChildField(parent: Field | undefined, key: string | number): Field | undefined {
    if (!parent) { return undefined; }

    // FieldDocument / FieldBlock expose `fields` as a Schema with its
    // own `_fields`. The child Field for `key` lives there.
    const sub = subFieldsOf(parent)?.[String(key)];
    if (sub) { return sub; }

    // FieldMultiple / FieldKeyValue expose `_itemsSchema` (private but
    // accessible). Every child shares the same `items` Field.
    const itemsSchema = (parent as unknown as { _itemsSchema?: { fields?: { items?: Field } } })._itemsSchema;
    if (itemsSchema && itemsSchema.fields && itemsSchema.fields.items) {
        return itemsSchema.fields.items;
    }

    return undefined;
}

/**
 * A populated record with the hid it was resolved under. The Resolver finds a record by its hid:
 * a content record in the collection of the hid's type under the hid's hex, a configuration by its
 * hid in its registry. That hid is the record's address. A content record's own `_hid` is what a
 * write stored, and one stored before FieldHid checked it may name another type (or be missing):
 * the read mask judges a populated record by the type its `_hid` names, so a record claiming a
 * type it is not stored as would be judged as that type over that type's schema, while its values
 * are those of the type it is — the references it really holds would never be judged. Copy-on-write.
 */
function asResolved(values: IValues, hid: string): IValues {
    if (!isWalkable(values) || Array.isArray(values)) {
        return values;
    }
    return String(values._hid ?? "") === hid ? values : { ...values, _hid: hid };
}

/**
 * The values a POPULATED reference contributes to the output, with the hid it was resolved under
 * (see asResolved), as the output's own copy. Config fields
 * resolve to their DEFINITION, not their raw values: definitions carry what
 * the field derives at construction (list-resolved enumeration items,
 * composite component schemas) — raw values deliberately do not, so they
 * round-trip to yml unchanged. A definition shares its parts with the live
 * field (a document's `fields` are the field's own values), so it is copied:
 * the walk writes the populated sub-fields into it, which used to write them
 * into the field the FieldService holds for every later read.
 */
function populatedValuesOf(populated: BaseCollection, hid: string): IValues {
    if (populated instanceof Field) {
        return asResolved(_.cloneDeep(populated.getDefinition()) as unknown as IValues, hid);
    }
    const values = asResolved(populated.cloneValues(), hid);
    // A populated reference carries its label (`_label`) like a resolver
    // output does — resolved from what is populated here, no deeper lookups;
    // without a template (or with one that resolves to nothing) the
    // title/label/name heuristic labels it, as LabelService does.
    const template = populated.schema.getReferenceLabel();
    const label = (template ? resolveLabelTemplate(template, values) : "") || defaultLabelOf(values);
    if (label) { values._label = label; }
    return values;
}

async function resolveReference(hid: string): Promise<BaseCollection | undefined> {
    if (!isHidString(hid)) { return undefined; }
    const refType = hidType(hid);
    try {
        return await Resolver.resolve(refType as "BaseCollection", hid);
    } catch {
        return undefined;
    }
}

/**
 * The budgets of one populate run for expanding records again (see populateByLevel for the rule;
 * populateByPath pays a repeated expansion from them the same way). A record's first expansion in
 * a run is free: it is bounded by the distinct records the run reaches, as it was when every record
 * was expanded at its first place only. Each further expansion places the record's references
 * again, and those records are what a run costs: their number, out of REEXPANSION_BUDGET, and their
 * size, out of REEXPANSION_BYTES. A field walked again pays the same way for its shape and its
 * widgets; a walk of a field's shape alone is paid from a second pair of budgets of the same size,
 * the shape budget (see populateByLevel). An expansion again is admitted only when both fit, and
 * never for a hub (see HUB_REFERENCES). The budgets hold per run, times the run's share (see
 * ReexpansionBudget). A list populates each row in its own run: a content list (findContent) gives
 * each row 1 / rows of the budgets, a config list (views, forms, displays, entities) keeps the
 * whole budgets for each row.
 *
 * In records (measured with the fields' widgets, the most one run asks for): expanding every place
 * of the his views at level 3 needs at most 178 (displays 96, forms 95, dashboards 24), and their
 * walks of a shape alone again 310 of the shape budget (displays and forms 126); an entity read
 * without a level asks nothing of the main budget and 388 of the shape budget; a content record
 * whose references and audit fields repeat needs 119 at level 3 and 361 at level 4. These figures
 * hold for one record read alone (a single read, or one row of a config list): it unfolds fully. A
 * row of a content list has only its share, so it unfolds less than the single read of the same
 * record.
 */
export const REEXPANSION_BUDGET = 512;

/**
 * The second budget of a run (see REEXPANSION_BUDGET): the size of the records its expansions again
 * place, each counted as its values as JSON (measured once per record and run). A cheap record can
 * name a large one: positions that all name one tax rate, whose country lists 5,000 members, cost
 * one record per place, but each place would carry the whole country again (100 positions: 24 MB
 * instead of 0.27 MB).
 *
 * Measured (the size a full unfold asks for, per run, with the fields' widgets): the his views at
 * level 3 at most 81 KB of the main budget and 114 KB of the shape budget, displays and forms 40 KB
 * of each, dashboards 8 KB, an entity read without a level 141 KB of the shape budget, a content
 * record whose references and audit fields repeat 85 KB at level 3 and 267 KB at level 4. For one
 * record read alone 2 MB unfolds all of them fully, with room for larger records, while the cases it
 * cuts ask for 10 MB and more. Sizes are counted in UTF-8 bytes, as the answer is sent. Like
 * REEXPANSION_BUDGET it holds per run, times the run's share: a row of a content list unfolds less.
 */
export const REEXPANSION_BYTES = 2_000_000;

/**
 * A record that names more records than this is a hub: it is never expanded again, whatever the
 * budgets have left. Admitted on a shallow level, a hub (a company with a backwards list of 400
 * deals) would take the budget the cheap records on the deeper levels need (the owner below 40
 * parties). The largest record expanded again in the his configuration names 40 records. Only the
 * records it names count: a field's sub-fields do not, so a document field with many sub-fields is
 * no hub (its walk again is still paid in records and bytes).
 */
export const HUB_REFERENCES = 64;

/** What expanding a record again at some places costs: the records it places and their size in bytes. */
interface IReexpansionCost {
    readonly records: number;
    /** Infinite for a hub, and for a record whose places alone pass the record budget: never admitted. */
    readonly bytes: number;
}

/** No records and no bytes: what a record without widgets adds to an expansion. */
const NO_COST: IReexpansionCost = { records: 0, bytes: 0 };

/**
 * What one populate run has spent of its budgets for expanding records again (see
 * REEXPANSION_BUDGET), and the rule that admits an expansion again. populateByLevel keeps two: one
 * for the expansions again, one of the same size for the walks again of a field's shape alone. A
 * run can take a share of the
 * budgets (more than 0, at most 1; 1 by default): a content list page gives each of its rows
 * 1 / rows, so the rows of a page together spend at most one budget (see
 * ContentResolver.findContent). Labels take no share (see LabelService).
 */
class ReexpansionBudget {
    private records = 0;
    private bytes = 0;
    private readonly maxRecords: number;
    private readonly maxBytes: number;

    public constructor(share: number = 1) {
        const part = Number.isFinite(share) && share > 0 ? Math.min(share, 1) : 1;
        this.maxRecords = REEXPANSION_BUDGET * part;
        this.maxBytes = REEXPANSION_BYTES * part;
    }

    /**
     * What expanding a record again at `places` more places costs. One expansion places `children`
     * and what `extra` counts (a field's widgets, measured already); `sizeOf` gives the size of one
     * child (cached per run). `references` is how many records the record names, its children
     * without a field's shape: more than HUB_REFERENCES make it a hub. A hub and a record whose
     * places alone pass the record budget are never admitted, so their children are not measured.
     */
    public async costOf(children: ReadonlyArray<string>, places: number, sizeOf: (hid: string) => Promise<number>, references: number = children.length, extra: IReexpansionCost = NO_COST): Promise<IReexpansionCost> {
        const records = places * (children.length + extra.records);
        if (references > HUB_REFERENCES || records > this.maxRecords) {
            return { records, bytes: Number.POSITIVE_INFINITY };
        }
        let size = extra.bytes;
        for (const hid of children) {
            size += await sizeOf(hid);
        }
        return { records, bytes: places * size };
    }

    /**
     * The larger part of either budget a cost takes. The records named again on a level are admitted
     * in this order, so a record cheap in number but placing large records (a tax rate whose country
     * lists 5,000 members) does not use up the bytes the cheap owners need.
     */
    public weightOf(cost: IReexpansionCost): number {
        return Math.max(cost.records / this.maxRecords, cost.bytes / this.maxBytes);
    }

    /** Whether a cost fits what is left of both budgets; it is charged when it does. */
    public admit(cost: IReexpansionCost): boolean {
        if (this.records + cost.records > this.maxRecords || this.bytes + cost.bytes > this.maxBytes) {
            return false;
        }
        this.records += cost.records;
        this.bytes += cost.bytes;
        return true;
    }
}

/** Orders candidates by their weight (see ReexpansionBudget.weightOf), then by hid, then by walk order. */
function compareCandidates(a: { weight: number; hid: string; first: number }, b: { weight: number; hid: string; first: number }): number {
    if (a.weight !== b.weight) {
        return a.weight < b.weight ? -1 : 1;
    }
    if (a.hid !== b.hid) {
        return a.hid < b.hid ? -1 : 1;
    }
    return a.first - b.first;
}

/** A record a populate run resolved: what each of its places gets a copy of, and its size. */
interface IResolvedRecord {
    record: BaseCollection;
    /** What each place gets a copy of (see populatedValuesOf). */
    values: IValues;
    /** The size of one place of it (see sizeOfPlace); measured when first needed. */
    bytes?: number;
}

/** Resolves a hid for its places: the record and the copy each place gets. */
async function resolveForPlaces(hid: string): Promise<IResolvedRecord | undefined> {
    const record = await resolveReference(hid);
    return record ? { record, values: populatedValuesOf(record, hid) } : undefined;
}

/**
 * The size of one place of a resolved record: its values as JSON in UTF-8 bytes, as the answer is
 * sent (a CJK character is 3 bytes, but one UTF-16 code unit of a string's length), measured once
 * per run. A record whose size cannot be measured counts as too large to be placed again.
 */
function sizeOfPlace(found: IResolvedRecord): number {
    if (found.bytes === undefined) {
        found.bytes = sizeOfValues(found.values);
    }
    return found.bytes;
}

/** Values as JSON in UTF-8 bytes; infinite when they cannot be stringified (see sizeOfPlace). */
function sizeOfValues(values: IValues): number {
    try {
        return Buffer.byteLength(JSON.stringify(values) ?? "");
    } catch {
        return Number.POSITIVE_INFINITY;
    }
}

/** A reference a populate path names in a record: where it sits, the hid, and the paths asked below it. */
interface IAskedReference {
    readonly path: FieldPath;
    readonly hid: string;
    /** The asked paths relative to the referenced record (`group` of `article.group` at `article`). */
    readonly below: ReadonlyArray<string>;
}

/**
 * Whether the parts of a path below `field` are entries, not field names: the items of a list (a
 * multiple, a referenceMultiple, a referenceBackwards) and the entries of a keyValue.
 */
function holdsEntries(field: Field | undefined): boolean {
    const fieldType = getFieldType(field);
    return fieldType === "multiple" || fieldType === "keyValue" || fieldType === "referenceMultiple" || fieldType === "referenceBackwards";
}

/** Where a value sits in a record: the names a populate path asks it by, and its place in walk order. */
interface IValuePlace {
    /** The names of the fields on its path, dotted, without list indexes and keyValue keys (`positions.article`). */
    readonly name: string;
    /** The same with the keys of its keyValues kept, list indexes still left out (`prices.de.unit`): one entry by its key. */
    readonly keyed: string;
    /** Its place in walk order, one number per part of its path (see placeOf). */
    readonly steps: ReadonlyArray<number>;
}

/**
 * The names and the walk order of the value at `path` in `collection`, found by following its fields
 * part by part. A part below a list or a keyValue is an entry and is left out of the name; any other
 * part is the name of a field and is kept, also when it is a number. The keyed name keeps a
 * keyValue's key as well, so a path can name one entry by its key, as a label template or the web
 * spells it (`dmap.de.ref`). The walk order has one number per part: a list index is its number, any
 * other key its position among the keys of its object in keysInWalkOrder (the fields' order, else the
 * keys sorted as text, as populateByLevel walks them). The positions in one object differ, so two
 * places compare in one total order. `ranks` caches the key positions of each object per run.
 */
function placeOf(collection: BaseCollection, path: FieldPath, ranks: WeakMap<object, Map<string, number>>): IValuePlace {
    const names: Array<string> = [];
    const keyed: Array<string> = [];
    const steps: Array<number> = [];
    let container: unknown = collection.values;
    let fields: Readonly<Record<string, unknown>> | undefined = collection.schema?.fields;
    let field: Field | undefined;
    for (const part of path) {
        const key = String(part);
        const entry = Array.isArray(container) || holdsEntries(field);
        const keyValueKey = !Array.isArray(container) && getFieldType(field) === "keyValue";
        if (Array.isArray(container)) {
            const index = Number(key);
            steps.push(Number.isInteger(index) ? index : Number.POSITIVE_INFINITY);
        } else if (isWalkable(container)) {
            let rank = ranks.get(container);
            if (!rank) {
                rank = new Map(keysInWalkOrder(container, entry ? undefined : fields).map((name, position) => [name, position]));
                ranks.set(container, rank);
            }
            steps.push(rank.get(key) ?? Number.POSITIVE_INFINITY);
        } else {
            steps.push(Number.POSITIVE_INFINITY);
        }
        if (entry) {
            if (keyValueKey) {
                keyed.push(key);
            }
            field = getChildField(field, key);
        } else {
            names.push(key);
            keyed.push(key);
            field = fields?.[key] instanceof Field ? fields[key] as Field : undefined;
        }
        container = isWalkable(container) ? (container as Record<string, unknown>)[key] : undefined;
        fields = subFieldsOf(field);
    }
    return { name: names.join("."), keyed: keyed.join("."), steps };
}

/** Orders two places by their walk order (see placeOf), number by number. */
function compareWalkSteps(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
    for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
        if (a[index] !== b[index]) {
            return a[index] < b[index] ? -1 : 1;
        }
    }
    return a.length - b.length;
}

/** Orders two paths part by part by their text: one total order, for places the walk order cannot tell apart. */
function compareTexts(a: FieldPath, b: FieldPath): number {
    for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
        const left = String(a[index]);
        const right = String(b[index]);
        if (left !== right) {
            return left < right ? -1 : 1;
        }
    }
    return a.length - b.length;
}

/**
 * The references of `collection` at the paths `populate` names (dotted, by the names of their
 * fields: without list indexes and keyValue keys, see placeOf). A path may also keep the keys of
 * the keyValues on the way to name one entry (`dmap.de.ref`, as label templates and the web spell
 * it); the keyValue's own name names every entry (`dmap.ref`). The caller names the paths, the
 * schema decides whether the value there names a record: only a reference is followed (see
 * isReferenceFieldType). A hid held by any other field is data — following it handed out a record
 * the holder's readers may not read, since the read mask judges references only. In the walk order
 * of populateByLevel (the schema's field order, list items by index, keyValue entries by their key
 * as text, see placeOf): never in the order the paths were asked in or the keys were stored in. The
 * paths asked below a reference are taken under each spelling that named it, and sorted.
 */
function askedReferencesIn(collection: BaseCollection, populate: ReadonlyArray<string>): Array<IAskedReference> {
    const asked = new Set(populate);
    const ranks = new WeakMap<object, Map<string, number>>();
    const found: Array<IAskedReference & { steps: ReadonlyArray<number> }> = [];
    eachFieldValueDeep(collection, (path, _fieldName, field) => {
        if (!isReferenceFieldType(field?.fieldType)) {
            return;
        }
        const place = placeOf(collection, path, ranks);
        const spellings = [...new Set([place.name, place.keyed])].filter((spelling) => asked.has(spelling));
        if (spellings.length === 0 || !_.has(collection.values, path)) {
            return;
        }
        const value: unknown = _.get(collection.values, path);
        if (isHidString(value)) {
            const below = new Set<string>();
            for (const spelling of spellings) {
                for (const other of populate) {
                    if (other.startsWith(`${spelling}.`)) {
                        below.add(other.slice(spelling.length + 1));
                    }
                }
            }
            found.push({ path, hid: value, below: [...below].sort(), steps: place.steps });
        }
    });
    found.sort((a, b) => compareWalkSteps(a.steps, b.steps) || compareTexts(a.path, b.path));
    return found.map(({ path, hid, below }) => ({ path, hid, below }));
}

/** A place of the output a populate path names, waiting for its turn. */
interface IPathPlace {
    readonly hid: string;
    readonly path: FieldPath;
    /** The asked paths relative to the record placed here: what expanding it places. */
    readonly below: ReadonlyArray<string>;
}

/**
 * Populates the references at the paths `populate` names (dotted, by the names of their fields,
 * without list indexes and keyValue keys: `positions.article`, and `prices` for every entry of the
 * keyValue `prices`, or `prices.de` for its entry `de` alone); a longer path populates the
 * references of a populated record (`positions.article.group`). Only a reference is followed (see
 * askedReferencesIn). Each place gets its own copy of the record (see populatedValuesOf), each hid
 * is resolved once per run.
 *
 * The walk goes path part by path part, like populateByLevel goes level by level, in walk order
 * (the schema's field order, list items by index and keyValue entries by their key as text,
 * whatever the order of `populate`; a path asked twice counts once),
 * with the same bounds: a place deeper than MAX_VALUE_DEPTH keeps its hid, and expanding a record
 * again is paid from the run's budgets (see REEXPANSION_BUDGET, REEXPANSION_BYTES, HUB_REFERENCES),
 * the records taking the smallest part of either budget first. What is free goes by the asked
 * paths: a place of a hid is expanded for free when the paths asked below it name one that no
 * earlier expansion of that hid placed (the root counts as expanded with all of `populate`), and
 * the paths it asks are then placed for that hid. So `left.next` and `right.links` of one record
 * are both placed, whichever is asked first. Any other place is paid; a place that does not fit
 * keeps the record's own values. `budgetShare` scales the budgets (see ReexpansionBudget).
 */
export async function populateByPath (props: {populate: string[], data: BaseCollection, validationOptions?: ISchemaValidationOptions, budgetShare?: number}): Promise<IValues> {
    const {data} = props;
    const populate = [...new Set(props.populate)];
    const output: IValues = data.cloneValues();

    // Each hid resolved once per run; every place gets a copy of its values.
    const resolved = new Map<string, Promise<IResolvedRecord | undefined>>();
    const resolveOnce = (hid: string): Promise<IResolvedRecord | undefined> => {
        let found = resolved.get(hid);
        if (!found) {
            found = resolveForPlaces(hid);
            resolved.set(hid, found);
        }
        return found;
    };
    const sizeOf = async (hid: string): Promise<number> => {
        const found = await resolveOnce(hid);
        return found ? sizeOfPlace(found) : 0;
    };
    // The references the paths below a record name in it, found once per record and paths.
    const asked = new Map<string, ReadonlyArray<IAskedReference>>();
    const askedOnce = (place: IPathPlace, found: IResolvedRecord): ReadonlyArray<IAskedReference> => {
        const key = [place.hid, ...place.below].join("\n");
        let references = asked.get(key);
        if (!references) {
            references = askedReferencesIn(found.record, place.below);
            asked.set(key, references);
        }
        return references;
    };

    const budget = new ReexpansionBudget(props.budgetShare);
    // The paths each hid was expanded with so far; the root's are all of populate (the walk itself).
    const covered = new Map<string, Set<string>>(data.values?._hid ? [[String(data.values._hid), new Set(populate)]] : []);
    let places: Array<IPathPlace> = askedReferencesIn(data, populate);
    while (places.length > 0) {
        // A place below the depth the read mask walks keeps its hid (see MAX_VALUE_DEPTH).
        places = places.filter((place) => place.path.length <= MAX_VALUE_DEPTH);
        // The records of one step are resolved together and placed in order.
        await Promise.all([...new Set(places.map((place) => place.hid))].map(resolveOnce));
        const placed: Array<{ place: IPathPlace; found: IResolvedRecord }> = [];
        for (const place of places) {
            const found = await resolveOnce(place.hid);
            if (!found) { continue; }
            _.set(output, place.path, _.cloneDeep(found.values));
            placed.push({ place, found });
        }

        // A place asking a path its hid was not expanded with yet is free; every other one is paid.
        const expand = new Array<boolean>(placed.length).fill(false);
        const again = new Map<string, Array<number>>();
        placed.forEach(({ place }, index) => {
            if (place.below.length === 0) {
                return;
            }
            const seen = covered.get(place.hid) ?? new Set<string>();
            if (place.below.some((path) => !seen.has(path))) {
                place.below.forEach((path) => seen.add(path));
                covered.set(place.hid, seen);
                expand[index] = true;
                return;
            }
            const key = [place.hid, ...place.below].join("\n");
            const indexes = again.get(key);
            if (indexes) {
                indexes.push(index);
            } else {
                again.set(key, [index]);
            }
        });
        // Each candidate is measured before the order is set; the sizes are cached per run.
        const candidates: Array<{ indexes: Array<number>; cost: IReexpansionCost; weight: number; hid: string; first: number }> = [];
        for (const indexes of again.values()) {
            const { place, found } = placed[indexes[0]];
            const children = askedOnce(place, found);
            const cost = await budget.costOf(children.map((child) => child.hid), indexes.length, sizeOf);
            candidates.push({ indexes, cost, weight: budget.weightOf(cost), hid: place.hid, first: indexes[0] });
        }
        candidates.sort(compareCandidates);
        for (const candidate of candidates) {
            if (budget.admit(candidate.cost)) {
                candidate.indexes.forEach((index) => {
                    expand[index] = true;
                });
            }
        }

        const next: Array<IPathPlace> = [];
        for (const [index, { place, found }] of placed.entries()) {
            if (!expand[index]) { continue; }
            for (const child of askedOnce(place, found)) {
                next.push({ hid: child.hid, path: [...place.path, ...child.path], below: child.below });
            }
        }
        places = next;
    }
    return output;
}

/**
 * Exclusions of populateByLevel by the type of the placed record (the type its hid names): paths
 * relative to that record whose value stays as stored, wherever the record is placed — the root
 * included. Example: `{ Menu: [["action", "workflow", "workflow"]] }`.
 */
export type PopulateExclusionsByType = Readonly<Record<string, ReadonlyArray<FieldPath>>>;

/** Whether a record is a field: its own shape (`items`, `fields`) and its widgets are walked as well. */
function isFieldRecord(schema: SchemaBase | undefined): boolean {
    return typeFamilyOf(schema?.name ?? "") === FIELD_TYPE_ROOT;
}

/** A reference in a record's values: where it sits, relative to the record, and the hid it names. */
interface IRelativeReference {
    readonly path: FieldPath;
    readonly hid: string;
}

/**
 * The keys of `value` in the order the walk takes them: first those `fields` names, in the order of
 * the fields (a record's schema, a document's or a block's sub-fields), then any other key sorted.
 * Without fields (a keyValue's entries, an object no field describes) every key is sorted. So the
 * walk never follows the order the keys were stored in.
 */
function keysInWalkOrder(value: object, fields: Readonly<Record<string, unknown>> | undefined): Array<string> {
    const keys = Object.keys(value);
    if (!fields) {
        return keys.sort();
    }
    const named = Object.keys(fields).filter((name) => Object.prototype.hasOwnProperty.call(value, name));
    const others = keys.filter((key) => !Object.prototype.hasOwnProperty.call(fields, key)).sort();
    return [...named, ...others];
}

/**
 * The references in `values`, found by the schema, in walk order (see keysInWalkOrder): a single
 * reference, the entries of a referenceMultiple or referenceBackwards, at any depth of documents
 * and lists. A path that `excluded` names is not walked: its value stays as stored.
 */
function referencesIn(values: unknown, schema: SchemaBase | undefined, excluded: (path: FieldPath) => boolean): Array<IRelativeReference> {
    const found: Array<IRelativeReference> = [];
    const visit = (value: unknown, field: Field | undefined, path: FieldPath): void => {
        if (excluded(path)) {
            return;
        }
        // Schema says this is a reference; the value should be a hid string (or for
        // `referenceMultiple` on a non-array, a single hid).
        if (isReferenceField(field) && typeof value !== "object") {
            const hid = String(value ?? "");
            if (isHidString(hid)) {
                found.push({ path, hid });
            }
            return;
        }
        if (Array.isArray(value)) {
            const fieldType = getFieldType(field);
            if (fieldType === "referenceMultiple" || fieldType === "referenceBackwards") {
                // Each entry is a reference of the parent type.
                value.forEach((item, index) => {
                    const hid = String(item ?? "");
                    if (isHidString(hid)) {
                        found.push({ path: [...path, String(index)], hid });
                    }
                });
                return;
            }
            // An array inside a FieldMultiple: the items are the sub-field.
            const itemsField = getChildField(field, 0);
            value.forEach((item, index) => visit(item, itemsField, [...path, String(index)]));
            return;
        }
        // Object: the sub-field by name (document, block) or the shared items field (multiple, keyValue).
        if (value && typeof value === "object") {
            for (const key of keysInWalkOrder(value, subFieldsOf(field))) {
                visit((value as Record<string, unknown>)[key], getChildField(field, key), [...path, key]);
            }
        }
    };
    if (values && typeof values === "object") {
        for (const key of keysInWalkOrder(values, schema?.fields)) {
            visit((values as Record<string, unknown>)[key], schema?.fields?.[key], [key]);
        }
    }
    return found;
}

/**
 * A field's own shape: the sub-fields its `items` (multiple, keyValue) or `fields` (document, block)
 * name, the sub-fields by sorted name. Fields use SchemaStarter, whose `_fields` is empty, so the
 * schema-driven walk cannot see these; only a field's are walked (a record of another type with
 * fields called `fieldType` and `items` is no field, and its `items` is data).
 */
function shapeOf(values: IValues): Array<IRelativeReference> {
    const found: Array<IRelativeReference> = [];
    const fieldType = values.fieldType;
    const items = values.items;
    if ((fieldType === "multiple" || fieldType === "keyValue") && typeof items === "string" && isHidString(items)) {
        found.push({ path: ["items"], hid: items });
    }
    const fields = values.fields;
    if ((fieldType === "document" || fieldType === "block") && isWalkable(fields) && !Array.isArray(fields)) {
        for (const key of Object.keys(fields).sort()) {
            const child = fields[key];
            if (typeof child === "string" && isHidString(child)) {
                found.push({ path: ["fields", key], hid: child });
            }
        }
    }
    return found;
}

/** A record a populateByLevel run resolved, with what each of its places needs. */
interface ILevelRecord extends IResolvedRecord {
    isField: boolean;
    /** The records one expansion places, its shape aside: what expanding it again costs (a field's shape on top). */
    references: ReadonlyArray<IRelativeReference>;
    /** A field's own shape (see shapeOf); empty for any other record. */
    shape: ReadonlyArray<IRelativeReference>;
}

/** The hids being expanded on the path to a place, the root's included, as a list up to the root. */
interface IAncestors {
    readonly hid: string;
    readonly up?: IAncestors;
}

function hasAncestor(ancestors: IAncestors | undefined, hid: string): boolean {
    for (let ancestor = ancestors; ancestor; ancestor = ancestor.up) {
        if (ancestor.hid === hid) {
            return true;
        }
    }
    return false;
}

/** A place of the output a hid names, waiting for its level. */
interface IPlace {
    readonly hid: string;
    readonly path: FieldPath;
    readonly ancestors: IAncestors | undefined;
    /**
     * Only fields between the root and this place, and no keyValue's items among them: the shape of
     * the populated record that boot builds in full (the rule without maxLevel, see sharesShapeAtBoot).
     */
    readonly inRootShape: boolean;
    /** Named by a field's `items` or `fields`: part of that field's own shape. */
    readonly inShape: boolean;
    /** Below a field walked for its shape only: walked for its shape only too. */
    readonly shapeOnly: boolean;
}

/** How a place is expanded: all its references (and a field's widgets), or a field's own shape only. */
type Expansion = "full" | "shape";

/**
 * Whether boot shares a field's shape between its places: a keyValue takes the registered field for
 * its items (FieldKeyValue sets that one instance), so the content schema build does not unfold it.
 * A document, a block and a multiple build their sub-fields from their values, at every place.
 */
function sharesShapeAtBoot(values: IValues | undefined): boolean {
    return values?.fieldType === "keyValue";
}

/**
 * populates all references of content by hierarchical level.
 *
 * Schema-driven walk: at each step we keep a reference to the Field
 * matching the current value position. Only when that Field is one of
 * the reference types (`reference`, `referenceMultiple`,
 * `referenceBackwards`) do we resolve the hid. Strings in non-reference
 * fields — even when they happen to be hid-shaped (Joi.string-typed
 * `defaultInputWidget`, `bundle` on FieldString etc.) — are walked
 * past unchanged.
 *
 * This restores the pre-refactor semantics, where the old
 * `value instanceof ReferenceValue` check only fired on values that
 * the three reference validators had wrapped. A naive hid-pattern-only
 * dispatch would chase every reference-shaped string in the tree
 * (incl. widgets, widget types, their bundles, etc.) and turn a normal
 * `ContentService.init` into a multi-minute hang.
 *
 * The walk goes level by level: the root's references are placed at level 0, the references of a
 * record expanded at level n at level n + 1. On each level the places are in walk order: the
 * schema's field order, a keyValue's entries and any key without a field sorted, never the order
 * the keys were stored in (see keysInWalkOrder). Each place gets its own copy of the record, so a
 * later change at one place (the read mask, a resolver writing into its output) never reaches
 * another place or the record. Each hid is resolved once per run. A place deeper than
 * MAX_VALUE_DEPTH (the depth the read mask walks) keeps its hid; `depthOffset` counts the levels
 * above the output in the answer it is merged into (1 for an entity merged under `entity`). A
 * record is expanded at a place up to `maxLevel` counted from the root, unless:
 * - it closes a real cycle: it is being expanded on the path to the place (the root included); it
 *   is placed there with its own values, its references as hids;
 * - with maxLevel, expanding it again does not fit the budgets. A record's first expansion is free
 *   and happens at its shallowest place (on one level, the first in walk order). Every further
 *   one is charged with the records it places, in number and in UTF-8 bytes, out of the run's
 *   budgets (REEXPANSION_BUDGET, REEXPANSION_BYTES, times `budgetShare`, see ReexpansionBudget),
 *   and a hub (a record naming more than HUB_REFERENCES records) is never expanded again. On each
 *   level every record named again is measured first (all places of the level times the records
 *   one expansion places, and their size), then they are admitted by the larger part of either
 *   budget they take, smallest first (ties by hid), as long as both budgets last; a record not
 *   admitted keeps its own values at its places of that level. So a repeated menu or owner is
 *   expanded at every place and only a hub or a record placing large records is cut, whatever
 *   the order of the keys;
 * - without maxLevel (a populate that dumps everything it reaches): expanding every place would
 *   unfold the configuration graph into every path through it (an entity of the his configuration
 *   passes 2,000,000 places). There a record other than a field is expanded at its shallowest
 *   place only, and a field walked again gets its shape alone, so its widgets stay at its first
 *   place. Within the shape of the populated record (a field reached from it through fields alone:
 *   an entity's fields, the sub-fields of a document or a block, the items of a multiple) that walk
 *   is free and complete: that shape mirrors the schema, which boot builds in full (FieldDocument,
 *   FieldBlock and FieldMultiple build their sub-fields from their values, at every place), and the
 *   content schema build reads it. A keyValue takes its items by reference, one shared instance (see
 *   sharesShapeAtBoot), so its items and what lies below them are outside that shape. Anywhere else
 *   the walk again is paid like a walk of a shape with maxLevel.
 *
 * A field's own shape (the sub-fields its `items` and `fields` name, and theirs) is walked at the
 * places of the field beyond maxLevel too; within maxLevel a field in a shape gets its widgets as
 * well. The first walk of a field in a run is free: a full expansion if it was never expanded, a
 * walk of its shape alone if its shape was never walked. A later full walk is paid like a record
 * expanded again, with the sub-fields it places, the records the field names and its widgets
 * (their number and their size, measured once per run). A later walk of the shape alone is paid
 * with the sub-fields it places from its own budget of the same size (the shape budget), admitted
 * on each level before the full expansions; a field whose full walk does not fit is tried again for
 * its shape alone. Only the records a field names count for a hub, never its sub-fields. A field
 * walked again that does not fit either keeps its own values at its places of that level. So
 * document fields that share sub-documents in many layers (an address under billing and shipping,
 * nested) do not unfold into every path through them. A widget is placed only within
 * MAX_VALUE_DEPTH: below a field at the depth it stays a hid.
 *
 * A deeper maxLevel keeps every record and widget a shallower one places on its levels (0 to
 * maxLevel - 1): levels 0 to maxLevel - 2 are within both maxLevels, so they see the same places and
 * decide the same, and no level depends on the levels below it. Beyond those levels nothing is kept
 * for sure. On each level the walks of a shape alone are admitted before the full expansions and
 * their retries, but they can still use the shape budget a later level needs, also for the fields
 * below records that only a deeper maxLevel expands. So a field's shape walked beyond those levels
 * can lose places: a document D named twice, whose sub-document E has 60 sub-fields, next to a
 * record N that lists E 8 times keeps E's sub-fields below the second D at maxLevel 1, but not at
 * maxLevel 2, where N is expanded and E's 9 walks again (540 records) no longer fit.
 *
 * `exclude` names root paths whose value stays as stored, `excludeByType` paths relative to a
 * record of a type, wherever it is placed (see PopulateExclusionsByType).
 *
 * @export
 * @param {{populate: string[], data: BaseCollection}} props
 */
export async function populateByLevel(props: {maxLevel?: number, data: BaseCollection, exclude?: Array<FieldPath>, excludeByType?: PopulateExclusionsByType, noFieldWidgets?: boolean, validationOptions?:  ISchemaValidationOptions, budgetShare?: number, depthOffset?: number}): Promise<IValues> {
    const {maxLevel, data, exclude, excludeByType, noFieldWidgets, budgetShare} = props;
    // How deep the output sits in the answer it is merged into: its places count from there.
    const depthOffset = Math.max(0, props.depthOffset ?? 0);

    const output: IValues = data.cloneValues();
    const rootExclusions = new Set((exclude ?? []).map((path) => path.join(".")));
    const typeExclusions = new Map(Object.entries(excludeByType ?? {}).map(([type, paths]) => [type, new Set(paths.map((path) => path.join(".")))]));
    const excludedFor = (type: string, isRoot: boolean) => (path: FieldPath): boolean => {
        const joined = path.join(".");
        return (isRoot && rootExclusions.has(joined)) || Boolean(typeExclusions.get(type)?.has(joined));
    };
    const withinLevel = (level: number): boolean => !maxLevel || level + 1 < maxLevel;

    // Each hid resolved once per run; every place gets a copy of its values.
    const resolved = new Map<string, Promise<ILevelRecord | undefined>>();
    const resolveOnce = (hid: string): Promise<ILevelRecord | undefined> => {
        let found = resolved.get(hid);
        if (!found) {
            found = resolveForPlaces(hid).then((placeable) => {
                if (!placeable) {
                    return undefined;
                }
                const { record } = placeable;
                const isField = isFieldRecord(record.schema);
                return {
                    ...placeable,
                    isField,
                    references: referencesIn(record.values, record.schema, excludedFor(hidType(hid), false)),
                    shape: isField ? shapeOf(record.values) : [],
                };
            });
            resolved.set(hid, found);
        }
        return found;
    };
    const sizeOf = async (hid: string): Promise<number> => {
        const found = await resolveOnce(hid);
        return found ? sizeOfPlace(found) : 0;
    };

    // A field's widgets, resolved once per run like the records: the widget's values and the
    // field type prefix its widget type is for, or undefined when either does not resolve.
    const widgets = new Map<string, Promise<{ values: IValues; forFieldsOf: string } | undefined>>();
    const widgetOnce = (hid: string, kind: string, fieldLabel: string): Promise<{ values: IValues; forFieldsOf: string } | undefined> => {
        let found = widgets.get(hid);
        if (!found) {
            found = (async () => {
                try {
                    const widget = await Resolver.resolve("FieldWidget", hid);
                    const widgetType = await Resolver.resolve("FieldWidgetType", widget.widgetType as string);
                    return { values: widget.cloneValues(), forFieldsOf: String(widgetType.forFieldsOf ?? "") };
                } catch (e) {
                    console.warn(`[populateByLevel] Failed to resolve ${kind} "${hid}" for field "${fieldLabel}": ${e instanceof Error ? e.message : e}`);
                    return undefined;
                }
            })();
            widgets.set(hid, found);
        }
        return found;
    };

    // Field._values.defaultInputWidget / defaultDisplayWidget are Joi.string-typed hid pointers (NOT
    // reference fields per the SchemaStarter schema), so the schema-driven walk can't see them.
    // Resolve them explicitly here, gated on the forFieldsOf prefix check.
    const widgetsOf = async (values: IValues): Promise<Array<{ kind: "defaultInputWidget" | "defaultDisplayWidget"; values: IValues }>> => {
        const fieldHid = values._hid ? String(values._hid) : "";
        const found: Array<{ kind: "defaultInputWidget" | "defaultDisplayWidget"; values: IValues }> = [];
        for (const kind of ["defaultInputWidget", "defaultDisplayWidget"] as const) {
            const widgetHid = isOfType<IField>(values, kind) ? values[kind] : undefined;
            if (!widgetHid) { continue; }
            const widget = await widgetOnce(String(widgetHid), kind, String(values.name ?? fieldHid));
            if (widget && (!widget.values.forField && fieldHid.startsWith(widget.forFieldsOf) || widget.values.forField === fieldHid)) {
                found.push({ kind, values: widget.values });
            }
        }
        return found;
    };
    const attachWidgets = async (values: IValues, path: FieldPath): Promise<void> => {
        // A widget sits one level below its field: never below the depth the read mask walks.
        if (depthOffset + path.length + 1 > MAX_VALUE_DEPTH) {
            return;
        }
        for (const widget of await widgetsOf(values)) {
            _.set(output, [...path, widget.kind], _.cloneDeep(widget.values));
        }
    };
    // What a field's widgets add to a place where it is expanded fully: their number and size,
    // measured once per field and run.
    const widgetCosts = new Map<string, Promise<IReexpansionCost>>();
    const widgetCostOf = (found: ILevelRecord, hid: string): Promise<IReexpansionCost> => {
        if (!found.isField || noFieldWidgets) {
            return Promise.resolve(NO_COST);
        }
        let cost = widgetCosts.get(hid);
        if (!cost) {
            cost = widgetsOf(found.record.values).then((widgets) => ({
                records: widgets.length,
                bytes: widgets.reduce((sum, widget) => sum + sizeOfValues(widget.values), 0),
            }));
            widgetCosts.set(hid, cost);
        }
        return cost;
    };

    // Records expanded so far in the run, the fields whose shape was walked so far (by a full
    // expansion or a walk of the shape alone), and what the walks again spent: expansions again on
    // the main budget, walks of a field's shape alone again on their own budget (same limits).
    const expanded = new Set<string>();
    const walked = new Set<string>();
    const budget = new ReexpansionBudget(budgetShare);
    const shapeBudget = new ReexpansionBudget(budgetShare);

    /** A walk again of one level: a hid at some places, the kind of walk, and its cost. */
    interface ICandidate { hid: string; kind: Expansion; indexes: Array<number>; cost: IReexpansionCost; weight: number; first: number }

    /** How each placed record of one level is expanded (see the rules above); undefined: its own values. */
    const decide = async (placed: ReadonlyArray<{ place: IPlace; found: ILevelRecord }>, within: boolean): Promise<Array<Expansion | undefined>> => {
        const expansions = new Array<Expansion | undefined>(placed.length);
        const firstHere = new Set<string>();
        const walkedHere = new Set<string>();
        // The places walked again on this level, by hid and kind of walk.
        const again = new Map<string, { kind: Expansion; indexes: Array<number> }>();
        placed.forEach(({ place, found }, index) => {
            if (hasAncestor(place.ancestors, place.hid)) {
                return;
            }
            // What this place would get: a field in a shape its shape, with its widgets within the level;
            // a field beyond the level its shape; any other record beyond the level nothing; else all.
            let kind: Expansion | undefined = found.isField && place.inShape
                ? (within && !place.shapeOnly ? "full" : "shape")
                : !within ? (found.isField ? "shape" : undefined) : "full";
            if (!kind) {
                return;
            }
            // The first walk in the run is free: a full one of a record never expanded, a walk of the
            // shape alone of a field whose shape was never walked.
            const first = kind === "full"
                ? !expanded.has(place.hid) && !firstHere.has(place.hid)
                : !walked.has(place.hid) && !walkedHere.has(place.hid);
            if (first) {
                if (kind === "full") { firstHere.add(place.hid); }
                walkedHere.add(place.hid);
                expansions[index] = kind;
                return;
            }
            if (!maxLevel) {
                // Without maxLevel a record other than a field is expanded at its shallowest place only.
                // A field walked again gets its shape alone, so its widgets stay at its first place; in
                // the root's own shape (what the content schema build reads) that walk is free.
                if (!found.isField) {
                    return;
                }
                kind = "shape";
                if (place.inRootShape) {
                    expansions[index] = kind;
                    return;
                }
            }
            const key = `${place.hid}\n${kind}`;
            const entry = again.get(key);
            if (entry) {
                entry.indexes.push(index);
            } else {
                again.set(key, { kind, indexes: [index] });
            }
        });

        // Each candidate is measured before the order is set; the sizes are cached per run. A field
        // pays for its shape too, and in a full expansion for its widgets; only references make a hub.
        const candidateOf = async (kind: Expansion, indexes: Array<number>, onBudget: ReexpansionBudget): Promise<ICandidate> => {
            const { place, found } = placed[indexes[0]];
            const children = kind === "full" ? [...found.references, ...found.shape] : found.shape;
            const references = kind === "full" ? found.references.length : 0;
            const extra = kind === "full" ? await widgetCostOf(found, place.hid) : NO_COST;
            const cost = await onBudget.costOf(children.map((child) => child.hid), indexes.length, sizeOf, references, extra);
            return { hid: place.hid, kind, indexes, cost, weight: onBudget.weightOf(cost), first: indexes[0] };
        };
        /** Admits candidates from one budget, lightest first; returns the ones it refused. */
        const admitFrom = (candidates: Array<ICandidate>, onBudget: ReexpansionBudget): Array<ICandidate> => {
            const refused: Array<ICandidate> = [];
            for (const candidate of candidates.sort(compareCandidates)) {
                const admitted = onBudget.admit(candidate.cost);
                for (const index of candidate.indexes) {
                    expansions[index] = admitted ? candidate.kind : undefined;
                }
                if (!admitted) {
                    refused.push(candidate);
                }
            }
            return refused;
        };
        // First the walks of a field's shape alone, on their own budget, then the full expansions on
        // the main budget, then the fields whose full walk did not fit, tried again for their shape
        // alone. This order holds within one level only: what a level spends of the shape budget (also
        // below records that only a deeper maxLevel expands) is gone for the levels after it.
        const shapes: Array<ICandidate> = [];
        const fulls: Array<ICandidate> = [];
        for (const { kind, indexes } of again.values()) {
            if (kind === "shape") {
                shapes.push(await candidateOf("shape", indexes, shapeBudget));
            } else {
                fulls.push(await candidateOf("full", indexes, budget));
            }
        }
        admitFrom(shapes, shapeBudget);
        const retried: Array<ICandidate> = [];
        for (const candidate of admitFrom(fulls, budget)) {
            if (placed[candidate.indexes[0]].found.isField) {
                retried.push(await candidateOf("shape", candidate.indexes, shapeBudget));
            }
        }
        admitFrom(retried, shapeBudget);
        return expansions;
    };

    const rootHid = data.values?._hid ? String(data.values._hid) : "";
    const rootAncestors: IAncestors | undefined = rootHid ? { hid: rootHid } : undefined;
    const rootType = rootHid ? hidType(rootHid) : String(data.schema?.name ?? "");
    const rootIsField = isFieldRecord(data.schema);
    let places: Array<IPlace> = [
        ...referencesIn(data.values, data.schema, excludedFor(rootType, true))
            .map((reference) => ({ hid: reference.hid, path: reference.path, ancestors: rootAncestors, inRootShape: true, inShape: false, shapeOnly: false })),
        ...(rootIsField ? shapeOf(data.values) : [])
            .map((reference) => ({ hid: reference.hid, path: reference.path, ancestors: rootAncestors, inRootShape: !sharesShapeAtBoot(data.values), inShape: true, shapeOnly: false })),
    ];
    if (rootIsField && !noFieldWidgets) {
        await attachWidgets(data.values, []);
    }

    for (let level = 0; places.length > 0; level++) {
        const placed: Array<{ place: IPlace; found: ILevelRecord }> = [];
        for (const place of places) {
            // A place below the depth the read mask walks keeps its hid (see MAX_VALUE_DEPTH).
            if (depthOffset + place.path.length > MAX_VALUE_DEPTH) { continue; }
            const found = await resolveOnce(place.hid);
            if (!found) { continue; }
            _.set(output, place.path, _.cloneDeep(found.values));
            placed.push({ place, found });
        }
        const expansions = await decide(placed, withinLevel(level));
        const next: Array<IPlace> = [];
        for (const [index, { place, found }] of placed.entries()) {
            const expansion = expansions[index];
            if (!expansion) { continue; }
            const ancestors: IAncestors = { hid: place.hid, up: place.ancestors };
            walked.add(place.hid);
            if (expansion === "full") {
                expanded.add(place.hid);
                for (const reference of found.references) {
                    next.push({ hid: reference.hid, path: [...place.path, ...reference.path], ancestors, inRootShape: place.inRootShape && found.isField, inShape: false, shapeOnly: false });
                }
                if (found.isField && !noFieldWidgets) {
                    await attachWidgets(found.record.values, place.path);
                }
            }
            // A keyValue's items leave the root's own shape: boot shares them (see sharesShapeAtBoot).
            const inRootShape = place.inRootShape && !sharesShapeAtBoot(found.record.values);
            for (const reference of found.shape) {
                next.push({ hid: reference.hid, path: [...place.path, ...reference.path], ancestors, inRootShape, inShape: true, shapeOnly: expansion === "shape" });
            }
        }
        places = next;
    }
    return output;
}


/**
 * Populates defaultInputWidget and defaultDisplayWidget references in a plain ISchema definition.
 * Use this when returning schema definitions from resolvers that don't go through populateByLevel.
 *
 * Returns a NEW schema tree — the input is treated as immutable. This
 * matters because schema definitions handed in here routinely share
 * object references with live Field instances' internal `_values`:
 * `FieldDocument.getDefinition()` returns `this.values.fields` by
 * reference, and `FilterSchema` / `FilterFormSchema` shallow-spread
 * (`{...field}`) those nested definitions when building filter blocks.
 * Mutating a widget hid into a widget object in place therefore used to
 * corrupt the cached ContentSchema's Field `_values` — the next attempt
 * to rebuild a Field from that definition (any `Schema.load` →
 * `getFieldInstance`) then hit Joi's `defaultInputWidget` must-be-a-
 * string rule with an `[object Object]` and threw. Building fresh field
 * objects keeps the resolution side-effect-free.
 */
export async function populateSchemaWidgets(schema: ISchema): Promise<ISchema> {
    const resolveWidget = async (hid: string, fieldLabel: string, kind: string): Promise<IValues | undefined> => {
        try {
            const widget = await Resolver.resolve("FieldWidget", hid);
            return widget.cloneValues();
        } catch (e) {
            console.warn(`[populateSchemaWidgets] Failed to resolve ${kind} "${hid}" for field "${fieldLabel}": ${e instanceof Error ? e.message : e}`);
            return undefined;
        }
    };

    const populateField = async (field: IField): Promise<IField> => {
        // Shallow copy so the caller's field object (which may be shared
        // with a live Field's _values) is never mutated.
        const out: IField = { ...field };
        const label = String(field.name ?? field._hid ?? "");

        if (typeof out.defaultInputWidget === "string") {
            const widget = await resolveWidget(out.defaultInputWidget, label, "defaultInputWidget");
            if (widget) { (out as any).defaultInputWidget = widget; }
        }
        if (typeof out.defaultDisplayWidget === "string") {
            const widget = await resolveWidget(out.defaultDisplayWidget, label, "defaultDisplayWidget");
            if (widget) { (out as any).defaultDisplayWidget = widget; }
        }

        // Recurse into document/block sub-fields, producing new objects.
        if (out.fields && typeof out.fields === "object" && !Array.isArray(out.fields)) {
            (out as any).fields = await populateLevel(out.fields as ISchema);
        }
        // Recurse into multiple/keyValue item field.
        if (out.items && typeof out.items === "object" && !Array.isArray(out.items)) {
            (out as any).items = await populateField(out.items as IField);
        }

        return out;
    };

    const populateLevel = async (schemaLevel: ISchema): Promise<ISchema> => {
        const result: ISchema = {};
        for (const [key, field] of Object.entries(schemaLevel)) {
            // Leave hid strings / non-field entries untouched.
            result[key] = (field && typeof field === "object" && !Array.isArray(field))
                ? await populateField(field as IField)
                : field;
        }
        return result;
    };

    return populateLevel(schema);
}


/**
 * extracts a field definition
 * @param schema A schema where a field should be extracted
 * @param path Array of path elements of the position of the field in the given schema
 * @returns Instance of the requested field or undefined if the path is not available
 */
export function getFieldByPath(schema: SchemaBase, path: FieldPath): Field | undefined {

    const runner = (levelPath: FieldPath, definition: SchemaBase): Field => {
        const field = definition.fields[levelPath[0]];

        if (field && isOfType<IFieldWithSubFields>(field, "getSubSchema") && levelPath.length > 1) {
            return runner(levelPath.slice(1, levelPath.length), field.getSubSchema());
        }

        if (field) {
            return field;
        }
    };

    return runner(path, schema);
}