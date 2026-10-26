import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { FieldPath, IFieldWithSubFields, ISchema, ISchemaValidationOptions } from "./ISchema.js";
import { isOfType } from "../utils/helper.js";
import BaseCollection from "../fields/BaseCollection.js";
import Field from "../fields/Field.js";
import Resolver from "../resolver/Resolver.js";
import SchemaBase from "./SchemaBase.js";
import _ from 'lodash';
import { resolveLabelTemplate } from "../labels/referenceLabelTemplate.js";
import { defaultLabelOf } from "herp-types/utils";
import { hidType, isHid } from "herp-types";
import Schema from "./Schema.js";

/**
 * @file Schema utilities: walking the fields of a schema and the values of a collection, partial
 * schemas, populating references by path (with their labels), populating schema widgets and
 * finding a field by path.
 */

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

export function eachFieldValueDeep (baseCollection: BaseCollection, adjuster: (path: FieldPath, fieldName: string, field: IField, value: unknown) => void) {

    const runner = (values: IValues | Array<IValues>, schema: SchemaBase, chain: FieldPath) => {
        // Stored nulls are legal (keepEmptyValues) and `typeof null ===
        // "object"` — guard both the entry and the object branches below,
        // otherwise a null document/keyValue value crashes the whole walk.
        if (!values) return;
        for (const[fieldName, value] of Object.entries(values)) {
            const subDocument = schema.name === "Field__multiple__items" ? schema.fields.items : schema.fields[fieldName];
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
                const definition: IField = schema.fields[fieldName] ? schema.fields[fieldName].getDefinition() : subDocument ? subDocument.getDefinition() : undefined;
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
 * Populates a specific path
 *
 * @export
 * @param {{populate: string[], data: BaseCollection, validationOptions?: ISchemaValidationOptions}} props
 * @return {*}  {Promise<IValues>}
 */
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
    if (!field) return undefined;
    const ctor = (field as unknown as { constructor?: { fieldType?: string } }).constructor;
    if (ctor && typeof ctor.fieldType === "string") return ctor.fieldType;
    const values = (field as unknown as { values?: { fieldType?: string } }).values;
    if (values && typeof values.fieldType === "string") return values.fieldType;
    return undefined;
}

function isReferenceField(field: Field | undefined): boolean {
    const ft = getFieldType(field);
    return ft === "reference" || ft === "referenceMultiple" || ft === "referenceBackwards";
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
    if (!parent) return undefined;

    // FieldDocument / FieldBlock expose `fields` as a Schema with its
    // own `_fields`. The child Field for `key` lives there.
    const nested = (parent as unknown as { fields?: unknown }).fields;
    if (nested && typeof nested === "object" && "fields" in nested) {
        const subFields = (nested as { fields: { [k: string]: Field } }).fields;
        if (subFields && typeof subFields === "object") {
            const sub = subFields[String(key)];
            if (sub) return sub;
        }
    }

    // FieldMultiple / FieldKeyValue expose `_itemsSchema` (private but
    // accessible). Every child shares the same `items` Field.
    const itemsSchema = (parent as unknown as { _itemsSchema?: { fields?: { items?: Field } } })._itemsSchema;
    if (itemsSchema && itemsSchema.fields && itemsSchema.fields.items) {
        return itemsSchema.fields.items;
    }

    return undefined;
}

/**
 * The values a POPULATED reference contributes to the output. Config fields
 * resolve to their DEFINITION, not their raw values: definitions carry what
 * the field derives at construction (list-resolved enumeration items,
 * composite component schemas) — raw values deliberately do not, so they
 * round-trip to yml unchanged.
 */
function populatedValuesOf(populated: BaseCollection): IValues {
    if (populated instanceof Field) {
        return populated.getDefinition() as unknown as IValues;
    }
    const values = populated.cloneValues();
    // A populated reference carries its label (`_label`) like a resolver
    // output does — resolved from what is populated here, no deeper lookups;
    // without a template (or with one that resolves to nothing) the
    // title/label/name heuristic labels it, as LabelService does.
    const template = populated.schema.getReferenceLabel();
    const label = (template ? resolveLabelTemplate(template, values) : "") || defaultLabelOf(values);
    if (label) values._label = label;
    return values;
}

async function resolveReference(hid: string): Promise<BaseCollection | undefined> {
    if (!isHidString(hid)) return undefined;
    const refType = hidType(hid);
    try {
        return await Resolver.resolve(refType as "BaseCollection", hid);
    } catch {
        return undefined;
    }
}

export async function populateByPath (props: {populate: string[], data: BaseCollection, validationOptions?: ISchemaValidationOptions}): Promise<IValues> {
    const {populate, data, validationOptions} = props;
    let output: IValues = data.cloneValues();

    // populateByPath is explicitly asked to resolve specific paths, so
    // the schema-driven gate doesn't apply here — the caller is the
    // authority on what to populate.
    let populationJobs: Array<Promise<void>> = [];
    eachFieldValueDeep(data, async (path) => {
        for (const pathToPopulate of populate) {
                if (pathToPopulate === path.filter(item => isNaN(Number(item))).join(".")) {
                    if (_.has(data.values, path)) {
                        const referenceValue = _.get(data.values, path);

                        if (isHidString(referenceValue)) {
                            populationJobs.push(
                                resolveReference(referenceValue).then(async (populatedData) => {
                                    if (!populatedData) return;
                                    let output2 = populatedValuesOf(populatedData);

                                    // extract all paths that contains this path. This paths are siblings of the current path and need to run a separate population
                                    const subPopulationPath = populate.filter(pathItem => pathItem.startsWith(pathToPopulate) && pathItem !== pathToPopulate);
                                    if (subPopulationPath.length >= 1) {
                                        output2 = await populateByPath({populate: subPopulationPath.map(item => item.replace(pathToPopulate + ".", "")), data: populatedData, validationOptions});
                                    }

                                    output = _.set(output, path, output2);
                                })
                            );
                        }
                    }

                }
        }
    });
    await Promise.all(populationJobs);
    return output;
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
 * @export
 * @param {{populate: string[], data: BaseCollection}} props
 */
 export async function populateByLevel(props: {maxLevel?: number, data: BaseCollection, exclude?: Array<FieldPath>, noFieldWidgets?: boolean, validationOptions?:  ISchemaValidationOptions}): Promise<IValues> {
    const {maxLevel, data, exclude, noFieldWidgets, validationOptions} = props;

    let output: IValues = data.cloneValues();
    const exclusions = exclude ? exclude.map(paths => paths.join(".")) : [];

    // Cycle guard: hids already expanded on this populate run. The config
    // reference graph is cyclic (e.g. Entity → defaultMenu → Menu → action →
    // Display → entity → …), so without this a reference that loops back would
    // recurse forever. A populated value is still set for a revisited hid — we
    // just don't recurse into it again.
    const visited = new Set<string>();
    const rootHid = data.values?._hid ? String(data.values._hid) : "";
    if (rootHid) visited.add(rootHid);

    const runValue = async (
        value: unknown,
        field: Field | undefined,
        path: FieldPath,
        level: number,
    ) => {
        if (exclusions.indexOf(path.join(".")) !== -1) {
            _.set(output, path, value);
            return;
        }

        // Schema says this is a reference; the value should be a hid
        // string (or for `referenceMultiple` on a non-array, a single
        // hid). Resolve via Resolver.
        if (isReferenceField(field) && typeof value !== "object") {
            const hid = String(value ?? "");
            if (isHidString(hid)) {
                const populated = await resolveReference(hid);
                if (populated) {
                    _.set(output, path, populatedValuesOf(populated));
                    if (!visited.has(hid) && ((maxLevel && level + 1 < maxLevel) || !maxLevel)) {
                        visited.add(hid);
                        await runValuesObject(populated.values, populated.schema, path, level + 1);
                    }
                }
            }
            return;
        }

        // Array — iterate using the items field. For
        // `referenceMultiple`/`referenceBackwards`, each entry is itself
        // a reference; for arrays inside a FieldMultiple the items are
        // the actual sub-field. The recursive `runValue` handles both.
        if (Array.isArray(value)) {
            const fieldType = getFieldType(field);
            if (fieldType === "referenceMultiple" || fieldType === "referenceBackwards") {
                // Each array entry is a reference of the parent type.
                // Treat each entry as if it were a single-reference value
                // by passing the parent field unchanged.
                for (let i = 0; i < value.length; i++) {
                    const hid = String(value[i] ?? "");
                    if (!isHidString(hid)) continue;
                    const populated = await resolveReference(hid);
                    if (populated) {
                        _.set(output, [...path, String(i)], populatedValuesOf(populated));
                        if (!visited.has(hid) && ((maxLevel && level + 1 < maxLevel) || !maxLevel)) {
                            visited.add(hid);
                            await runValuesObject(populated.values, populated.schema, [...path, String(i)], level + 1);
                        }
                    }
                }
                return;
            }
            const itemsField = getChildField(field, 0);
            for (let i = 0; i < value.length; i++) {
                await runValue(value[i], itemsField, [...path, String(i)], level);
            }
            return;
        }

        // Object — descend. For each property, look up the sub-field via
        // the parent (document/block keyed by name; multiple/keyValue
        // shares the same items field).
        if (value && typeof value === "object") {
            for (const [key, val] of Object.entries(value)) {
                const subField = getChildField(field, key);
                await runValue(val, subField, [...path, key], level);
            }
        }
    };

    const walkFieldWidgets = async (
        values: IValues,
        path: FieldPath,
    ) => {
        if (noFieldWidgets) return;
        // Field._values.defaultInputWidget / defaultDisplayWidget are
        // Joi.string-typed hid pointers (NOT reference fields per the
        // SchemaStarter schema), so the schema-driven walk can't see
        // them. Resolve them explicitly here, gated on the forFieldsOf
        // prefix check that was already present pre-refactor.
        const fieldHid = values._hid ? String(values._hid) : "";
        if (isOfType<IField>(values, "defaultInputWidget") && values.defaultInputWidget) {
            try {
                const widget = await Resolver.resolve("FieldWidget", values.defaultInputWidget as string);
                const widgetValues = widget.cloneValues();
                const widgetType = await Resolver.resolve("FieldWidgetType", widget.widgetType as string);
                const forFieldsOf = String(widgetType.forFieldsOf ?? "");
                if (!widgetValues.forField && fieldHid.startsWith(forFieldsOf) || widgetValues.forField === fieldHid) {
                    _.set(output, [...path, "defaultInputWidget"], widgetValues);
                }
            } catch (e) {
                console.warn(`[populateByLevel] Failed to resolve defaultInputWidget "${values.defaultInputWidget}" for field "${values.name ?? fieldHid}": ${e instanceof Error ? e.message : e}`);
            }
        }
        if (isOfType<IField>(values, "defaultDisplayWidget") && values.defaultDisplayWidget) {
            try {
                const widget = await Resolver.resolve("FieldWidget", values.defaultDisplayWidget as string);
                const widgetValues = widget.cloneValues();
                const widgetType = await Resolver.resolve("FieldWidgetType", widget.widgetType as string);
                const forFieldsOf = String(widgetType.forFieldsOf ?? "");
                if (!widgetValues.forField && fieldHid.startsWith(forFieldsOf) || widgetValues.forField === fieldHid) {
                    _.set(output, [...path, "defaultDisplayWidget"], widgetValues);
                }
            } catch (e) {
                console.warn(`[populateByLevel] Failed to resolve defaultDisplayWidget "${values.defaultDisplayWidget}" for field "${values.name ?? fieldHid}": ${e instanceof Error ? e.message : e}`);
            }
        }
    };

    const runValuesObject = async (
        values: unknown,
        schema: SchemaBase | undefined,
        path: FieldPath,
        level: number,
    ) => {
        if (!values || typeof values !== "object") return;
        for (const [key, val] of Object.entries(values)) {
            const field = schema?.fields?.[key];
            await runValue(val, field, [...path, key], level);
        }
        // Field-internal sub-references — Fields use SchemaStarter, whose
        // `_fields` is empty, so the schema-driven loop above can't see
        // their sub-field hooks. Recover the pre-refactor behavior where
        // populating a Field also populated its `items` (multiple,
        // keyValue) or `fields[name]` (document, block) child references.
        await walkFieldShape(values as IValues, path, level);
        // And the field-widget hooks (Joi.string-typed hid pointers).
        await walkFieldWidgets(values as IValues, path);
    };

    const walkFieldShape = async (
        values: IValues,
        path: FieldPath,
        level: number,
    ) => {
        const ft = (values as { fieldType?: string }).fieldType;
        if (!ft) return;

        const canRecurse = (maxLevel && level + 1 < maxLevel) || !maxLevel;

        if (ft === "multiple" || ft === "keyValue") {
            const items = (values as { items?: unknown }).items;
            if (typeof items === "string" && isHidString(items)) {
                const populated = await resolveReference(items);
                if (populated) {
                    _.set(output, [...path, "items"], populatedValuesOf(populated));
                    if (!visited.has(items) && canRecurse) {
                        visited.add(items);
                        await runValuesObject(populated.values, populated.schema, [...path, "items"], level + 1);
                    }
                }
            }
        }

        if (ft === "document" || ft === "block") {
            const fields = (values as { fields?: unknown }).fields;
            if (fields && typeof fields === "object" && !Array.isArray(fields)) {
                for (const [key, val] of Object.entries(fields as Record<string, unknown>)) {
                    if (typeof val !== "string" || !isHidString(val)) continue;
                    const populated = await resolveReference(val);
                    if (!populated) continue;
                    _.set(output, [...path, "fields", key], populatedValuesOf(populated));
                    if (!visited.has(val) && canRecurse) {
                        visited.add(val);
                        await runValuesObject(populated.values, populated.schema, [...path, "fields", key], level + 1);
                    }
                }
            }
        }
    };

    await runValuesObject(data.values, data.schema, [], 0);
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
            if (widget) (out as any).defaultInputWidget = widget;
        }
        if (typeof out.defaultDisplayWidget === "string") {
            const widget = await resolveWidget(out.defaultDisplayWidget, label, "defaultDisplayWidget");
            if (widget) (out as any).defaultDisplayWidget = widget;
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