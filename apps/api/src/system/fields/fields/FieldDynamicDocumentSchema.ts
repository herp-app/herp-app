import type { IValues } from "../BaseCollection.js";
import type { IField } from "../Field.js";
import type { FieldPosition, IFieldPreparation, IFieldWithPreparation, IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldDynamicDocumentSchema as IFieldDynamicDocumentSchemaBase, ISchema as ISchemaBase } from "herp-types";
import { composeEffectiveSchema } from "herp-core";
import { FEATURE_KEY, fieldTypeOf } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import type { Hid } from "herp-types";
import Joi from "joi";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import FieldIndex from "./index.js";
import _ from "lodash";
import ValidationError, { ValidationErrorType } from "../../schemas/ValidationError.js";
import { extractEmbeddedWidgets, reattachEmbeddedWidgets, validateEmbeddedWidget } from "./dynamicDocumentEmbeddedWidgets.js";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import { followedReference } from "../storedReferences.js";
import { loadPreparationRecord } from "../../schemas/preparationRecords.js";

/**
 * @file The dynamicDocumentSchema field type, the definition half of the dynamic-document field
 * pair. Its value is a schema written on a record, such as the attribute list of a product. It
 * checks that the schema is flat and well formed, each entry against its field type's definition
 * schema. An entry does not take the key `feature` of a field configuration. The schema it inherits
 * is read from the record the sibling reference stores (its declared type), with system context,
 * so a stored schema never contradicts what it inherits.
 */

export interface IFieldDynamicDocumentSchema extends OverrideKeys<IFieldDynamicDocumentSchemaBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/** Container types that may never appear as a schema entry. */
const FORBIDDEN_ENTRY_TYPES = new Set(["block", "document", "dynamicDocumentSchema", "dynamicDocumentValues"]);

/** Types that may not sit inside a repeatable group (keeps groups flat). */
const FORBIDDEN_GROUP_MEMBER_TYPES = new Set(["block", "document", "multiple", "dynamicDocumentSchema", "dynamicDocumentValues"]);

// An entry never takes the key FEATURE_KEY. In the tree it names the feature of its bundle a field
// belongs to. An entry has no yml and belongs to no feature.

/**
 * The DEFINITION half of the dynamic-document field pair: its VALUE is a schema
 * authored on a record (e.g. a product's attribute definition) rather than in a
 * field config.
 *
 * It deliberately does NOT extend `FieldSchema` — that type keeps its own job
 * (config-only, no widget) and stays untouched. What this type adds is the
 * structural contract that makes the authored schema storable and queryable in
 * any adapter:
 *
 *   - entries are FLAT: no `block`, no bare `document`, no nesting of the pair
 *   - the ONE sanctioned exception is a repeatable group — `multiple` whose
 *     items are a `document` of non-container sub-fields
 *   - `options.allowedFieldTypes` narrows what an author may pick at all
 *   - `options.maxFields` caps the number of own entries
 *   - `defaultInputWidget` / `defaultDisplayWidget` may hold an EMBEDDED
 *     widget instance (record-authored entries have no FieldWidget configs) —
 *     see `dynamicDocumentEmbeddedWidgets`
 *
 * `inheritFrom` names a sibling reference plus the schema field on the
 * referenced record; composing the effective schema is a read-side concern, so
 * validation here only checks that the declaration is well formed.
 */
export default class FieldDynamicDocumentSchema extends Field implements IFieldWithPreparation {

    static fieldType: IFieldDynamicDocumentSchema["fieldType"] = "dynamicDocumentSchema";
    static fieldInformation = { label: "Dynamic Document Schema", description: "A schema authored on a record, defining fields for a matching values field" };

    public readonly storageType = StorageTypes.Object;

    declare public readonly defaultValue: IFieldDynamicDocumentSchema["defaultValue"];
    public readonly inheritFrom?: IFieldDynamicDocumentSchema["inheritFrom"];

    private _protectedPaths: Array<string> = [];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__dynamicDocumentSchema").toString()),
        fieldType: Joi.string().valid("dynamicDocumentSchema").required(),
        inheritFrom: Joi.object().keys({
            referenceField: Joi.string().required().label("Reference Field"),
            schemaField: Joi.string().required().label("Schema Field"),
        }).optional().label("Inherit From"),
        defaultValue: Joi.object().keys().pattern(/./, Joi.any()).optional(),
        options: Field.schemaOptions.keys({
            allowedFieldTypes: Joi.array().items(Joi.string()).optional().label("Allowed Field Types"),
            maxFields: Joi.number().optional().label("Maximum Fields"),
        }),
    }).id("FieldDynamicDocumentSchema");

    static schema = new SchemaStarter(fieldTypeOf(FieldDynamicDocumentSchema.fieldType), FieldDynamicDocumentSchema.schemaRaw);

    constructor(field: IFieldDynamicDocumentSchema) {
        super(field, FieldDynamicDocumentSchema.schema);
        this.inheritFrom = field.inheritFrom;
    }

    public protect(fieldPath?: FieldPosition): this {
        if (!fieldPath) {
            this._protected = true;
        } else {
            this._protectedPaths.push(fieldPath);
        }
        return this;
    }

    /** Allowed field types for entries, or `undefined` when unrestricted. */
    private get _allowedFieldTypes(): Set<string> | undefined {
        const allowed = (this.options as { allowedFieldTypes?: Array<string> } | undefined)?.allowedFieldTypes;
        return allowed && allowed.length > 0 ? new Set(allowed) : undefined;
    }

    /**
     * Enforces the storage contract on a single entry: flat, with repeatable
     * groups as the one exception.
     */
    private _assertStorableEntry(fieldName: string, definition: IField): void {
        const fieldType = String(definition.fieldType);

        if (FORBIDDEN_ENTRY_TYPES.has(fieldType)) {
            throw new ValidationError({
                path: [...this._path, fieldName],
                message: `The field type "${fieldType}" is not storable here. Use a repeatable group (multiple of a flat document) when several values belong together.`,
                schemaName: this.name,
            });
        }

        const allowed = this._allowedFieldTypes;
        if (allowed && !allowed.has(fieldType)) {
            throw new ValidationError({
                path: [...this._path, fieldName],
                message: `The field type "${fieldType}" is not allowed here.`,
                schemaName: this.name,
            });
        }

        if (fieldType !== "multiple") { return; }

        const items = (definition as { items?: IField }).items;
        if (!items || typeof items !== "object") {
            throw new ValidationError({
                path: [...this._path, fieldName],
                message: "A list needs an item definition.",
                schemaName: this.name,
            });
        }

        const itemType = String(items.fieldType);

        // A list of plain values — the item type underlies the same rules.
        if (itemType !== "document") {
            if (FORBIDDEN_GROUP_MEMBER_TYPES.has(itemType)) {
                throw new ValidationError({
                    path: [...this._path, fieldName, "items"],
                    message: `A list of "${itemType}" is not storable here.`,
                    schemaName: this.name,
                });
            }
            if (allowed && !allowed.has(itemType)) {
                throw new ValidationError({
                    path: [...this._path, fieldName, "items"],
                    message: `The field type "${itemType}" is not allowed here.`,
                    schemaName: this.name,
                });
            }
            return;
        }

        // A repeatable group — its members must all be plain values.
        const groupFields = (items as { fields?: Record<string, IField> }).fields ?? {};
        for (const [memberName, member] of Object.entries(groupFields)) {
            const memberType = String((member as IField)?.fieldType);
            if (FORBIDDEN_GROUP_MEMBER_TYPES.has(memberType) || !memberType || memberType === "undefined") {
                throw new ValidationError({
                    path: [...this._path, fieldName, memberName],
                    message: `A group may only contain plain values, "${memberType}" is not one.`,
                    schemaName: this.name,
                });
            }
            if (allowed && !allowed.has(memberType)) {
                throw new ValidationError({
                    path: [...this._path, fieldName, memberName],
                    message: `The field type "${memberType}" is not allowed here.`,
                    schemaName: this.name,
                });
            }
        }
    }

    /**
     * Loads the schema this one inherits from, so `validate` can enforce the
     * add-only rule. Runs on every write path (see `Schema.prepare`); returns
     * `undefined` when the field does not inherit or the source is not set yet.
     *
     * Composition itself is a READ concern — consumers merge inherited and own
     * entries where they need the effective schema, so the stored value stays
     * what this record actually defines.
     *
     * The source is the record the sibling reference stores (its declared type
     * with the given id), never one a payload hid of another type names. It is read
     * with system context, as the values half reads it (see FieldDynamicDocumentValues):
     * the add-only rule holds for every writer, so a stored schema never contradicts
     * what it inherits. What this accepts: a writer who may not read the source
     * learns an inherited entry's name and type from a refused conflict.
     */
    public async prepare({ values, valuesBefore, fieldOf }: IFieldPreparation): Promise<ISchemaBase | undefined> {
        if (!this.inheritFrom) { return undefined; }

        const referenceField = this.inheritFrom.referenceField;
        const sourceHid = followedReference(fieldOf?.(referenceField), values?.[referenceField] ?? valuesBefore?.[referenceField]);
        if (!sourceHid) { return undefined; }

        try {
            // System context, not the writer's reader (`readRecord`), so the add-only rule holds for every writer.
            const content = await loadPreparationRecord(sourceHid);
            const inherited = content?.values?.[this.inheritFrom.schemaField];
            return inherited && typeof inherited === "object" ? inherited as ISchemaBase : undefined;
        } catch {
            return undefined; // unreachable source — validate stays permissive
        }
    }


    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;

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

        // return default value if no value is given
        if (
            validationMode !== ValidationMode.update
            && this.defaultValue !== undefined
            && value === undefined
            && valueBeforeUpdate === undefined
        ) {
            return this.defaultValue;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        let joi = Joi.object().keys().pattern(/./, Joi.any());

        if (
            [ValidationMode.update, ValidationMode.saveLoad, ValidationMode.saveRead].indexOf(validationMode) === -1
            && this.optional !== true
        ) {
            joi = joi.required().min(1);
        }

        const joiValidation = joi.validate(value);
        if (joiValidation.error) {
            throw new ValidationError({
                path: this._path,
                message: joiValidation.error.details[0].message,
            });
        }

        let output: { [key: string]: IField } = joiValidation.value;

        // Validate every entry against its own field class, then against the
        // structural contract. Only AUTHORING passes the gate: stored values are
        // trusted (saveLoad/saveRead/read), so tightening `allowedFieldTypes`
        // later never makes an existing record unreadable — it only blocks the
        // next edit.
        const isAuthoring = validationMode === ValidationMode.create || validationMode === ValidationMode.update;
        if (isAuthoring && output) {
            const maxFields = (this.options as { maxFields?: number } | undefined)?.maxFields;
            if (maxFields !== undefined && Object.keys(output).length > maxFields) {
                throw new ValidationError({
                    path: this._path,
                    message: `At most ${maxFields} fields are allowed here.`,
                    schemaName: this.name,
                });
            }

            // A record may ADD entries and REFINE inherited ones — narrowing only.
            // Changing what an inherited field IS would break the comparability
            // the whole category depends on (see composeEffectiveSchema).
            const inherited = validationOptions.prepared?.get(this._path.join("/")) as ISchemaBase | undefined;
            if (inherited) {
                const { conflicts } = composeEffectiveSchema(inherited, output as unknown as ISchemaBase);
                if (conflicts.length > 0) {
                    const conflict = conflicts[0];
                    throw new ValidationError({
                        path: [...this._path, conflict.key],
                        message: `"${conflict.key}" ${conflict.reason}.`,
                        schemaName: this.name,
                    });
                }
            }

            for (const [fieldName, fieldConfiguration] of Object.entries(output)) {
                if (!fieldConfiguration || typeof fieldConfiguration !== "object" || Array.isArray(fieldConfiguration)) {
                    throw new ValidationError({
                        path: [...this._path, fieldName],
                        message: "is not a field definition.",
                        schemaName: this.name,
                    });
                }

                const fieldSchema = FieldIndex.find(field => field.fieldType === fieldConfiguration.fieldType);
                if (!fieldSchema) {
                    throw new ValidationError({
                        path: [...this._path, fieldName],
                        message: "has a wrong type.",
                    });
                }

                // The explicit position (see IDynamicSchemaEntry.order) is
                // not a field-config key — the type's schemaRaw would reject
                // it — so it is detached here, checked, and reattached below.
                const { order: entryOrder, ...entryWithoutOrder } = fieldConfiguration as unknown as Record<string, unknown>;
                if (entryOrder !== undefined && (typeof entryOrder !== "number" || !Number.isFinite(entryOrder))) {
                    throw new ValidationError({
                        path: [...this._path, fieldName, "order"],
                        message: "must be a number.",
                        schemaName: this.name,
                    });
                }

                // `feature` is a field-config key: it names the feature a field of the tree
                // belongs to. An entry is written on a record and belongs to no feature. So the
                // key is detached too, and refused below like a key the type does not know.
                const namesFeature = Object.hasOwn(entryWithoutOrder, FEATURE_KEY);
                delete entryWithoutOrder[FEATURE_KEY];

                // Embedded widget instances (record-authored entries have no
                // FieldWidget configs) would fail the hid-string pattern of
                // the type's schemaRaw — extract them first, validate their
                // own shape, and reattach after the entry passed.
                const { stripped, widgets } = extractEmbeddedWidgets(entryWithoutOrder);
                for (const embedded of widgets) {
                    const widgetError = validateEmbeddedWidget(embedded.widget);
                    if (widgetError) {
                        throw new ValidationError({
                            path: [...this._path, fieldName, ...embedded.path],
                            message: widgetError,
                            schemaName: this.name,
                        });
                    }
                }

                const joiFieldValidation = fieldSchema.schemaRaw.validate(stripped);
                if (joiFieldValidation.error) {
                    const errorDetails = joiFieldValidation.error.details[0];
                    // A custom rule carries its text in the context; Joi's own errors (a required
                    // setting such as an asset field's asset type) only in the detail itself.
                    const contextMessage: unknown = errorDetails.context?.message;
                    throw new ValidationError({
                        path: [...this._path, fieldName, ...errorDetails.path.map(item => item.toString())],
                        message: typeof contextMessage === "string" ? contextMessage : errorDetails.message,
                        type: ValidationErrorType.required,
                        schemaName: this.name,
                    });
                }
                // After the check of the type, so a wrong setting of the entry is still named first.
                // Another key the type does not know is named first too, also when it stands
                // after `feature` in the entry. The entry is refused either way.
                if (namesFeature) {
                    throw new ValidationError({
                        path: [...this._path, fieldName, FEATURE_KEY],
                        message: `"${FEATURE_KEY}" is not allowed`,
                        type: ValidationErrorType.required,
                        schemaName: this.name,
                    });
                }

                const validated = reattachEmbeddedWidgets(joiFieldValidation.value as Record<string, unknown>, widgets);
                output[fieldName] = (entryOrder !== undefined ? { ...validated, order: entryOrder } : validated) as unknown as IField;
                this._assertStorableEntry(fieldName, output[fieldName]);
            }
        }

        let protectedValues: IValues = {};
        for (const protectionPath of this._protectedPaths) {
            const protectedValue = _.get(valueBeforeUpdate, protectionPath);
            if (protectedValue) {
                protectedValues = _.set(protectedValues as IValues, protectionPath, protectedValue);
            }
        }

        // REPLACE semantics, deliberately: the authoring widget always sends the
        // full remaining map, so merging the stored value back in would
        // resurrect every deleted entry (and every removed sub-key). Only
        // protected paths are carried over — and into a FRESH object, because
        // `valueBeforeUpdate` is the caller's loaded record: mutating it would
        // corrupt the before-snapshot the update event is built from.
        output = _.merge({}, output, protectedValues);

        if (Object.keys(output).length === 0) {
            return undefined;
        }

        return output;
    }

    public getDefinition(): IFieldDynamicDocumentSchema {
        return {
            ...super.getDefinition(),
            fieldType: FieldDynamicDocumentSchema.fieldType,
            ...(this.inheritFrom ? { inheritFrom: this.inheritFrom } : {}),
            defaultValue: this.defaultValue,
        };
    }
}
