import type { IValues } from "../BaseCollection.js";
import type { IFieldPreparation, IFieldWithPreparation, IPrepareOptions, ISchema as ISchemaInternal, IValidationOptions, PreparedFieldValues } from "../../schemas/ISchema.js";
import type { IDynamicSchemaSource, IFieldDynamicDocumentValues as IFieldDynamicDocumentValuesBase, ISchema as ISchemaBase } from "herp-types";
import { composeEffectiveSchema } from "herp-core";
import { fieldTypeOf } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import type { Hid } from "herp-types";
import Joi from "joi";
import Field from "../Field.js";
import Schema from "../../schemas/Schema.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import { stripEmbeddedWidgets } from "./dynamicDocumentEmbeddedWidgets.js";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import { followedReference } from "../storedReferences.js";
import { loadPreparationRecord, type IPreparationRecord } from "../../schemas/preparationRecords.js";

/**
 * @file The values half of a dynamic document: its schema is read at runtime from a source record
 * (e.g. a product's attribute schema), resolved in the preparation pass and validated against. The
 * source is the record the sibling reference stores (its declared type, never a payload hid of
 * another type), and so is the record whose schema the source inherits. Both are read with system
 * context, not as the writer reads them, so a stored record keeps its values
 * and stays writable for a writer who may not read its source. The writer's reader, whether the
 * write is to a stored record, and the values of the whole record go on to the runtime schema's own
 * preparations (a serial entry, a dateRange entry that needs the record's tenant).
 */

export interface IFieldDynamicDocumentValues extends OverrideKeys<IFieldDynamicDocumentValuesBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/** What the preparation pass hands to `validate`. */
export interface IPreparedDynamicSchema {
    /** The record the schema was read from. */
    sourceHid: string;
    /** Identity of that schema revision — the sub-schema cache key. */
    cacheKey: string;
    /** The schema itself, as authored on the source record. */
    schema: ISchemaBase;
    /**
     * Preparations of the RUNTIME schema's own fields (e.g. a vocabulary
     * attribute's terms), keyed by their full validate-time paths — merged
     * into the options the sub-schema build receives.
     */
    prepared?: PreparedFieldValues;
}

function isEmptyValue(value: unknown): boolean {
    if (value === undefined || value === null) { return true; }
    return typeof value === "object" && !Array.isArray(value) && Object.keys(value as object).length === 0;
}

/**
 * The INSTANCE half of the dynamic-document field pair: stores values against a
 * schema that is resolved at RUNTIME from a referenced record — e.g. an order
 * position holding attribute values defined by its product.
 *
 * `build` is synchronous, so the schema cannot be loaded inside `validate`.
 * The field therefore implements `IFieldWithPreparation`: write paths await
 * `Schema.prepare`, which loads the source record and stores the resolved
 * schema for `validate` to pick up. Read paths skip the pass and the field
 * stays tolerant, so stored records remain readable even when the definition
 * moved on.
 *
 * `schemaSource` names a SIBLING reference on the same schema level plus the
 * schema field on the referenced entity — exactly one indirection. The source is
 * the record the sibling stores (its declared type with the given id, see
 * storedReferences), never one a payload hid of another type names.
 *
 * The source and the parent it inherits from are read with system context, not
 * as the writer reads them. Reading them as the writer did
 * dropped the stored entries of a parent the writer may not read on every save,
 * and refused every update of a record whose source they may not read, even one
 * that leaves the values alone. What this accepts: a writer who
 * may write the record but not read its source gets the source's defaults (and
 * its entry names in a refusal) in their own record.
 */
export default class FieldDynamicDocumentValues extends Field implements IFieldWithPreparation {

    static fieldType: IFieldDynamicDocumentValues["fieldType"] = "dynamicDocumentValues";
    static fieldInformation = { label: "Dynamic Document Values", description: "Values validated against a schema defined on a referenced record" };

    public readonly storageType = StorageTypes.Object;

    public readonly schemaSource: IFieldDynamicDocumentValues["schemaSource"];
    declare public readonly defaultValue: IFieldDynamicDocumentValues["defaultValue"];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__dynamicDocumentValues").toString()),
        fieldType: Joi.string().valid("dynamicDocumentValues").required(),
        schemaSource: Joi.object().keys({
            referenceField: Joi.string().required().label("Reference Field"),
            schemaField: Joi.string().required().label("Schema Field"),
        }).required().label("Schema Source"),
        defaultValue: Joi.object().keys().pattern(/./, Joi.any()).optional(),
        options: Field.schemaOptions.keys({
            partial: Joi.boolean().optional().label("Partial"),
        }),
    }).id("FieldDynamicDocumentValues");

    static schema = new SchemaStarter(fieldTypeOf(FieldDynamicDocumentValues.fieldType), FieldDynamicDocumentValues.schemaRaw);

    constructor(field: IFieldDynamicDocumentValues) {
        super(field, FieldDynamicDocumentValues.schema);
        this.schemaSource = field.schemaSource;
    }

    /** A partial field accepts a subset — required entries may stay empty. */
    private get _partial(): boolean {
        return (this.options as { partial?: boolean } | undefined)?.partial === true;
    }

    /**
     * Loads the schema of the referenced record. Runs before `validate` on every
     * write path (see `Schema.prepare`); returns `undefined` when there is no
     * reference yet, the sibling is no reference, or it names no record. The
     * source is the record the sibling reference stores, never one a payload hid
     * of another type names. It is read with system context (see the class note):
     * the writer's reader (`readRecord`) only goes on to the runtime schema's own
     * preparations, e.g. a serial entry's record path, together with
     * `existingRecord` and the values of the whole record (see IFieldPreparation).
     */
    public async prepare({ values, valuesBefore, allocateCounters, fieldOf, readRecord, existingRecord, rootValues, rootValuesBefore }: IFieldPreparation): Promise<IPreparedDynamicSchema | undefined> {
        const referenceField = this.schemaSource.referenceField;
        const sourceHid = followedReference(fieldOf?.(referenceField), values?.[referenceField] ?? valuesBefore?.[referenceField]);
        if (!sourceHid) { return undefined; }

        let content: IPreparationRecord | undefined;
        try {
            // System context, not the writer's reader, so a stored record keeps its values (see the class note).
            content = await loadPreparationRecord(sourceHid);
        } catch {
            return undefined; // unreachable source — validate decides how to react
        }
        if (!content) { return undefined; }

        // A source that defines NOTHING of its own is not the same as no source:
        // a product may inherit every attribute from its product type, and the
        // composition below is what produces its effective schema. Bailing out
        // here made that record unusable — the values field reported "no schema
        // could be resolved" for a perfectly configured product, because the
        // inheritance branch was never reached.
        const ownValue = content.values?.[this.schemaSource.schemaField];
        const own = (ownValue && typeof ownValue === "object" ? ownValue : {}) as ISchemaBase;

        const revision = content.values.updatedAt instanceof Date
            ? content.values.updatedAt.toISOString()
            : String(content.values.updatedAt ?? "");

        // The source's schema field may inherit (e.g. a product extending its
        // product type). Composition happens HERE rather than in storage, so
        // each record keeps only what it defines itself and a change to the
        // inherited schema reaches every record without touching them.
        const inheritance = (content.schema?.fields?.[this.schemaSource.schemaField] as { inheritFrom?: IDynamicSchemaSource } | undefined)?.inheritFrom;
        if (!inheritance) {
            return {
                sourceHid,
                cacheKey: `${sourceHid}:${revision}`,
                schema: own,
                prepared: await this._prepareRuntimeFields(own, values, valuesBefore, { readRecord, existingRecord, rootValues, rootValuesBefore }),
            };
        }

        // The parent is the record the source's own reference stores (its declared type), read with
        // system context like the source: a parent the writer may not read still gives the entries
        // the record stores for it, so a save keeps them.
        const parentHid = followedReference(content.fieldOf(inheritance.referenceField), content.values[inheritance.referenceField]);
        if (!parentHid) {
            return { sourceHid, cacheKey: `${sourceHid}:${revision}`, schema: own };
        }

        let parentRevision = "";
        let inherited: ISchemaBase | undefined;
        try {
            const parent = await loadPreparationRecord(parentHid);
            const value = parent?.values?.[inheritance.schemaField];
            inherited = value && typeof value === "object" ? value as ISchemaBase : undefined;
            parentRevision = parent?.values?.updatedAt instanceof Date
                ? parent.values.updatedAt.toISOString()
                : String(parent?.values?.updatedAt ?? "");
        } catch {
            inherited = undefined; // unreachable parent — fall back to own entries
        }

        // Read stays tolerant: a conflicting own entry is dropped in favour of
        // the inherited one instead of failing (the write path rejects it).
        const { schema } = composeEffectiveSchema(inherited, own);

        return {
            sourceHid,
            // Both revisions: the effective schema changes when either side does.
            cacheKey: `${sourceHid}:${revision}|${parentHid}:${parentRevision}`,
            schema,
            prepared: await this._prepareRuntimeFields(schema, values, valuesBefore, { allocateCounters, readRecord, existingRecord, rootValues, rootValuesBefore }),
        };
    }

    /**
     * Runs the preparation pass over the RESOLVED runtime schema itself, so its
     * preparable entries (e.g. a vocabulary attribute) get their groundwork on
     * writes exactly like statically configured fields — `validate` merges the
     * result into the options of the sub-schema build. The runtime schema
     * cannot nest this field type again (forbidden entry types), so this does
     * not recurse further. The writer's reader goes along: a runtime entry that
     * loads a record reads it as the writer does, and on a stored record leaves a
     * serial missing that the read cannot fill (`existingRecord`).
     */
    private async _prepareRuntimeFields(schema: ISchemaBase, values: IValues | undefined, valuesBefore: IValues | undefined, options: IPrepareOptions): Promise<PreparedFieldValues | undefined> {
        if (Object.keys(schema).length === 0) { return undefined; }

        const ownKey = this._path[this._path.length - 1] ?? "";
        const ownValue = values?.[ownKey];
        const ownBefore = valuesBefore?.[ownKey];
        const asMap = (candidate: unknown): IValues | undefined =>
            candidate !== null && typeof candidate === "object" && !Array.isArray(candidate) ? candidate as IValues : undefined;
        const valueMap = asMap(ownValue);
        const beforeMap = asMap(ownBefore);
        if (!valueMap && !beforeMap) { return undefined; } // nothing to check — writes without a value skip the cost

        try {
            // Embedded widgets are a rendering concern — the Field
            // constructors would reject their object shape.
            const subSchema = new Schema(`Field_dynamicDocumentValues_${this._hid}_prepare`, { generateHid: false })
                .setPath(this._path)
                .load(stripEmbeddedWidgets(schema as Record<string, unknown>) as unknown as ISchemaInternal);
            const prepared = await subSchema.prepare(valueMap, beforeMap, options);
            return prepared.size > 0 ? prepared : undefined;
        } catch {
            return undefined; // an unloadable runtime schema fails at validation, not here
        }
    }

    /**
     * Prepares the resolved schema for loading: when the field is partial,
     * required-enforcement is dropped so a subset validates.
     */
    private _loadableSchema(schema: ISchemaBase): ISchemaBase {
        if (!this._partial) { return schema; }

        const output: Record<string, unknown> = {};
        for (const [fieldName, definition] of Object.entries(schema)) {
            output[fieldName] = { ...(definition as object), optional: true };
        }
        return output as ISchemaBase;
    }

    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode, schemaCache } = validationOptions;

        // its a non changing update - no value should be updated
        if (validationMode === ValidationMode.update && value === undefined && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is protected
        if (validationMode === ValidationMode.update && this._protected && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is forbidden but on update return the value before
        if (this._forbidden && validationMode === ValidationMode.update && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is forbidden
        if (this._forbidden) {
            return undefined;
        }

        // this field should be reset
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        // empty object when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return {};
        }

        const isAuthoring = validationMode === ValidationMode.create || validationMode === ValidationMode.update;
        const prepared = validationOptions.prepared?.get(this._path.join("/")) as IPreparedDynamicSchema | undefined;

        // A configured default behaves like on every other field type — and then
        // runs through the resolved schema below instead of bypassing it.
        if (
            validationMode !== ValidationMode.update
            && this.defaultValue !== undefined
            && value === undefined
            && valueBeforeUpdate === undefined
        ) {
            value = this.defaultValue;
        }

        if (isEmptyValue(value)) {
            // CREATE only, like every other field type: a record written before
            // this field became required must stay updatable (and deletable).
            // And only when the resolved schema actually REQUIRES something —
            // a source without attributes (or with only optional ones) leaves
            // nothing to demand, and without a resolved source the reference
            // field's own required-ness is the gate ("empty reference ⇒ no
            // schema ⇒ no value").
            const requiresInput = prepared !== undefined
                && Object.values(prepared.schema).some(entry => (entry as { optional?: boolean } | undefined)?.optional !== true);
            if (validationMode === ValidationMode.create && this.optional !== true && !this._partial && requiresInput) {
                throw new ValidationError({
                    path: this._path,
                    message: "This field is required",
                });
            }
            return undefined;
        }

        if (typeof value !== "object" || Array.isArray(value)) {
            throw new ValidationError({
                path: this._path,
                message: "This field holds a set of values.",
            });
        }

        if (!prepared) {
            // Nothing was resolved. While authoring that is an error — values
            // without their schema are meaningless — but a read must never fail
            // on it, so stored values pass through untouched.
            if (isAuthoring) {
                throw new ValidationError({
                    path: this._path,
                    message: `No schema could be resolved through "${this.schemaSource.referenceField}". Select the referenced record first.`,
                    schemaName: this.name,
                });
            }
            return value;
        }

        // Widgets embedded in the entries never reach the runtime schema —
        // they are a rendering concern, and the Field constructors would
        // reject their object shape on the widget keys.
        const definition = stripEmbeddedWidgets(this._loadableSchema(prepared.schema) as Record<string, unknown>) as ISchemaBase;
        const schemaName = `Field_dynamicDocumentValues_${this._hid}_${prepared.cacheKey}${this._partial ? "_partial" : ""}`
            .replace(/[^A-Za-z0-9_]/g, "_");

        // The cache is typed on the base class; only Schema instances are ever
        // stored under these generated names.
        let subSchema = schemaCache?.getSchema(schemaName) as Schema | undefined;
        if (!subSchema) {
            subSchema = new Schema(schemaName, { generateHid: false }).load(definition as unknown as ISchemaInternal);
            schemaCache?.setSchema(subSchema);
        }

        // The runtime schema's own preparations (see `_prepareRuntimeFields`)
        // join the pass-through options — keyed by the same full paths the
        // sub-schema's fields carry after `setPath`.
        const subOptions = prepared.prepared
            ? { ...validationOptions, prepared: new Map([...(validationOptions.prepared ?? []), ...prepared.prepared]) }
            : validationOptions;

        const output = subSchema
            .setPath(this._path)
            .build(value as IValues, valueBeforeUpdate as IValues, subOptions)
            .values;

        if (Object.keys(output).length === 0) {
            return undefined;
        }

        return output;
    }

    public getDefinition(): IFieldDynamicDocumentValues {
        return {
            ...super.getDefinition(),
            fieldType: FieldDynamicDocumentValues.fieldType,
            schemaSource: this.schemaSource,
            defaultValue: this.defaultValue,
        };
    }
}
