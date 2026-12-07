import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { FieldPosition, IPrepareOptions, ISchema, ISchemaValidationOptions, IValidationOptions, IFieldWithPreparation, IFieldWithSubFields, PreparedFieldValues } from "./ISchema.js";
import { ValidationMode } from "./ISchema.js";
import Field from "../fields/Field.js";
import BaseCollection from "../fields/BaseCollection.js";
import SchemaBase, { type ISchemaOptions } from "./SchemaBase.js";
import { getFieldInstance } from "../fields/fields/index.js";
import _ from 'lodash';
import FieldHid from "../fields/fields/FieldHid.js";
import ValidationError from "./ValidationError.js";
import type { ResolverContext } from "herp-expressions";
import { hasExpressions, resolve as resolveExpression } from "herp-expressions";
import { releaseCounterDraws } from "../counters/counterDraws.js";

/**
 * @file The field-backed schema: builds and validates values field by field (`build`), runs the
 * asynchronous preparation pass write paths need first (`prepare`) and resolves the expressions
 * of fields in resolve mode. Its own `_hid` field identifies its records when it mints them (see
 * FieldHid's `recordIdentity`). The preparation pass hands each field the fields of its level, so a
 * field that loads a record by a value follows only a reference, the writer's reader, so it reads
 * only what the writer may read, whether the write is to a record that is already stored, and the
 * values of the whole record, so a field at any depth reads the record's tenant. A
 * validation error of a sensitive field never carries its value.
 *
 * A `null` in the data of an update means "empty": the key is left out, for every field type. For
 * records (`nullEmpties`) a create reads it the same way, and no default fills it. An absent key
 * means "not given". With `applyDefaults: false` an absent key also stays absent (see
 * ISchemaValidationOptions). A required field without a value is refused there too. Each field
 * says what counts as no value (Field.isEmptyValue), so an empty keyValue counts as well.
 */

/**
 * A Schema variant that handles the schema structure with Field instances.
 *
 * @export
 * @class Schema
 * @extends {SchemaBase}
 */


/**
 * Deep check for values that still carry an unresolved `{{…}}` template.
 * Used to reject expression DEFAULTS that nothing could resolve — see the
 * guard in `Schema.build`.
 */
function containsUnresolvedExpression(value: unknown): boolean {
    if (typeof value === "string") { return hasExpressions(value); }
    if (Array.isArray(value)) { return value.some(containsUnresolvedExpression); }
    if (value !== null && typeof value === "object") {
        return Object.values(value as Record<string, unknown>).some(containsUnresolvedExpression);
    }
    return false;
}

export default class Schema extends SchemaBase {

    private static _systemResolverContextFn: (() => ResolverContext) | null = null;

    /**
     * Register the system resolver context provider (called once at startup to avoid circular imports).
     */
    static setSystemResolverContext(fn: () => ResolverContext) {
        Schema._systemResolverContextFn = fn;
    }

    private static _getSystemResolverContext(): ResolverContext {
        return Schema._systemResolverContextFn ? Schema._systemResolverContextFn() : {};
    }

    constructor(name: string, options?: ISchemaOptions) {
        super(name);

        const generateHid = options?.generateHid ?? true;

        // The schema's own `_hid` is the identity of its records when it mints them: a content
        // record's then names the record's own type on every write (see FieldHid).
        this.setField("_hid", new FieldHid({
            type: "field",
            name: "_hid",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "hid",
            label: "hERP ID",
            idType: name,
            optional: !generateHid,
        }, { recordIdentity: generateHid }));

        if (generateHid) {
            this.protectField("_hid");
        }

        return this;
    }

    /**
     * Set/Add a configured Field to this schema like a key value pair.
     *
     * @param {string} fieldName the key of the value
     * @param {Field} field the type the values can be
     * @return {*}  {Schema}
     * @memberof Schema
     */
    setField(fieldName: string, field: Field): this {
        field.setPath([...this.path, fieldName]);
        this._fields[fieldName] = field;
        return this;
    }


    /**
     * Creates field instances to the schema with given field configurations
     *
     * @param {ISchema} fields
     * @memberof Schema
     */
    load(fields: ISchema): this {
        for (const [fieldName, field] of Object.entries(fields)) {
            try {
                this.setField(fieldName, getFieldInstance(field));
            } catch (e) {
                // Name the culprit: without it a single bad entry fails the whole
                // schema with no hint which one. An unpopulated reference arrives
                // as its bare hid string, which is the common cause.
                const shape = typeof field === "string" ? `unresolved reference "${field}"` : typeof field;
                throw new Error(`Schema "${this.name}", field "${fieldName}" (${shape}): ${(e as Error).message}`);
            }
        }
        return this;
    }


    /**
     * exports the schema as a definition object in the same format that can be loaded into a schema
     *
     * @return {*}  {ISchema}
     * @memberof Schema
     */
    getDefinition(): ISchema {
        let schema: ISchema = {};

        for (const [fieldName, field] of Object.entries(this._fields)) {
            schema[fieldName] = field.getDefinition();
        }

        return schema;
    }

    

    /**
     * Runs the ASYNCHRONOUS preparation pass over this schema's fields.
     *
     * `build` is synchronous everywhere, so a field that needs to load
     * something first (e.g. the record whose data defines its runtime schema)
     * cannot do it inside `validate`. Fields implementing `IFieldWithPreparation`
     * get their chance here, and each result is stored under the field's
     * VALIDATE-TIME path for `validate` to read back via `options.prepared`.
     *
     * Write paths (resolvers, which are async anyway) await this and hand the
     * result to `build`. Read paths skip it — fields stay tolerant when nothing
     * was prepared, so stored records remain readable.
     *
     * The walk RECURSES into container fields (document/block keyed, multiple
     * indexed, keyValue keyed — values-guided, so entry paths carry the same
     * index/key segment the container's validate stamps), and each preparable
     * field receives the value map of ITS OWN level — the "sibling reference on
     * the same level" rule holds at any depth. Subtrees without any values on
     * either side are skipped, so schemas without nested preparable data pay
     * nothing. Array/key entries pair data and before by position, matching the
     * containers' own update semantics.
     *
     * Each field gets the fields of its level (`fieldOf`), which say which of the
     * level's values are references, and `options.readRecord`, the writer's read
     * of a record it loads: what a field follows is what the record stores (see
     * IFieldPreparation); a serial's record path reads it as far as the writer may
     * read it, a dynamic document's source with system context (so a stored record
     * keeps its schema and values). A write for a user hands in its payload with
     * every reference as its stored hid (SchemaUtils.referencesAsStored).
     * `options.existingRecord` marks a write to a stored record (see
     * IFieldPreparation.existingRecord). Every field gets the values of the whole
     * record as `rootValues` (see IFieldPreparation.rootValues).
     */
    async prepare(data?: IValues, dataBeforeUpdate?: IValues, options?: IPrepareOptions): Promise<PreparedFieldValues> {
        const prepared: PreparedFieldValues = new Map();
        // Rooted at the schema's own position: a POSITIONED sub-schema (e.g. a
        // runtime schema prepared by a values field) keys its results with the
        // same full paths its fields carry at validate time.
        const fields = this._fields;
        await this._collectPreparations(fields, (name) => fields[name], this.path, data, dataBeforeUpdate, prepared, {
            allocateCounters: options?.allocateCounters === true,
            readRecord: options?.readRecord,
            existingRecord: options?.existingRecord === true,
            // The first call is for the whole record, a positioned sub-schema hands the record on
            rootValues: options?.rootValues ?? data,
            rootValuesBefore: options?.rootValuesBefore ?? dataBeforeUpdate,
        });
        return prepared;
    }


    private async _collectPreparations(
        fields: { [fieldName: string]: Field },
        fieldOf: (name: string) => Field | undefined,
        basePath: Array<string>,
        values: IValues | undefined,
        valuesBefore: IValues | undefined,
        prepared: PreparedFieldValues,
        options: IPrepareOptions,
    ): Promise<void> {
        const { allocateCounters, readRecord, existingRecord, rootValues, rootValuesBefore } = options;
        // The fields of this level, as the definitions a preparation reads (one per field, on demand).
        const definitions = new Map<string, IField | undefined>();
        const definitionOf = (name: string): IField | undefined => {
            if (!definitions.has(name)) {
                definitions.set(name, fieldOf(name)?.getDefinition());
            }
            return definitions.get(name);
        };
        for (const [fieldName, field] of Object.entries(fields)) {
            const path = [...basePath, fieldName];

            const preparable = field as unknown as Partial<IFieldWithPreparation>;
            if (typeof preparable.prepare === "function") {
                // `path` handed along because container entries share ONE field
                // instance — its stamped `_path` cannot name the entry, this can.
                const result = await preparable.prepare({ values, valuesBefore, path, allocateCounters, fieldOf: definitionOf, readRecord, existingRecord, rootValues, rootValuesBefore });
                if (result !== undefined) {
                    prepared.set(path.join("/"), result);
                }
            }

            const container = field as unknown as Partial<IFieldWithSubFields>;
            if (typeof container.getSubSchema !== "function") { continue; }

            const childValues = this._asValueMap(values?.[fieldName]);
            const childBefore = this._asValueMap(valuesBefore?.[fieldName]);
            if (!childValues && !childBefore) { continue; } // nothing to resolve below

            const subFields = container.getSubSchema().fields;

            // Entry containers hold ONE synthetic `items` field and stamp each
            // entry's path with its index/key at validate time — mirror that.
            // `fieldType` lives on the class, instances only serialize it.
            const fieldType = (field.constructor as { fieldType?: string }).fieldType;
            if (fieldType === "multiple" || fieldType === "keyValue") {
                const item = subFields.items;
                if (!item) { continue; }
                const keys = new Set([...Object.keys(childValues ?? {}), ...Object.keys(childBefore ?? {})]);
                for (const key of keys) {
                    await this._collectPreparations(
                        { [key]: item },
                        // Every entry of the level is a value of the list's items.
                        () => item,
                        path,
                        childValues,
                        childBefore,
                        prepared,
                        options,
                    );
                }
                continue;
            }

            // Keyed containers (document, block): sub-fields sit under their own
            // names, one level down.
            await this._collectPreparations(subFields, (name) => subFields[name], path, childValues, childBefore, prepared, options);
        }
    }


    /** Arrays included: entry containers read their entries by index key. */
    private _asValueMap(value: unknown): IValues | undefined {
        return value !== null && typeof value === "object" ? value as IValues : undefined;
    }


    /**
     * `prepare` + `build` in one step — the write-path entry point.
     *
     * Any field that needs asynchronous groundwork (see `prepare`) gets it here,
     * so callers do not have to know which field types those are. Read paths keep
     * calling `build` directly and stay tolerant.
     */
    async buildPrepared(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Promise<BaseCollection> {
        const prepared = await this.prepare(data, dataBeforeUpdate, { allocateCounters: options?.allocateCounters });
        try {
            return this.build(data, dataBeforeUpdate, { ...options, prepared });
        } catch (error) {
            // A build that fails never stores its counter numbers — give them back.
            await releaseCounterDraws(prepared);
            throw error;
        }
    }


    /**
     * Builds a BaseCollection instance containing this schema and the given data
     *
     * @param {*} data a javascript data object with the same structure as this schema
     * @param {*} dataBeforeUpdate a javascript data object with the before it will be changed with the object in parameter data. if empty it means the creation of data.
     * @return {*}  {BaseCollection}
     * @memberof Schema
     */
    build(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): BaseCollection {
        try {
            const validationMode: ValidationMode =
                options?.validationMode ? options.validationMode :
                    data && dataBeforeUpdate ? ValidationMode.update :
                        ValidationMode.create;

            // check for non existing fields
            if (options?.strict) {
                const notIncludedFields = Object.keys(data).filter(fieldName => !Object.keys(this._fields).includes(fieldName));
                if (notIncludedFields.length > 0) {
                    throw new ValidationError({
                        path: [notIncludedFields[0]],
                        message: "This field is not valid",
                    });
                }
            }

            let output: IValues = {};

            const authoring = validationMode === ValidationMode.create || validationMode === ValidationMode.update;

            for (const [fieldName, field] of Object.entries(this._fields)) {
                const hasIncomingValue = !!data && Object.prototype.hasOwnProperty.call(data, fieldName);
                // Not `dataBeforeUpdate.hasOwnProperty(...)`: a stored entry can be named
                // "hasOwnProperty" (dynamic document values), and then that call fails.
                const valueBefore = dataBeforeUpdate && Object.prototype.hasOwnProperty.call(dataBeforeUpdate, fieldName) ? dataBeforeUpdate[fieldName] : undefined;

                // A null empties the field. A protected or forbidden field keeps its stored value
                // on an update, which its own validate decides. A create refuses it for a required
                // field; an update leaves that to the strict re-validation of the whole record
                // (a null entry of a list wrapper there just removes the entry).
                if (
                    authoring
                    && (options?.nullEmpties === true || validationMode === ValidationMode.update)
                    && hasIncomingValue
                    && data![fieldName] === null
                    && !options?.keepEmptyValues
                    && !(validationMode === ValidationMode.update && (field.protected || field.forbidden) && valueBefore !== undefined)
                ) {
                    if (validationMode === ValidationMode.create && field.optional !== true && !field.forbidden) {
                        throw new ValidationError({ path: field.path, message: "This field is required" });
                    }
                    continue;
                }

                // Without defaults an absent key is validated as an update with nothing before:
                // that fills no default, but a field still generates its own value.
                const withoutDefault = options?.applyDefaults === false
                    && !hasIncomingValue
                    && validationMode !== ValidationMode.update
                    && !field.generatesValue;

                let val = this._validateField(
                    field,
                    {...options, validationMode: withoutDefault ? ValidationMode.update : validationMode},
                    hasIncomingValue ? data![fieldName] : undefined,
                    valueBefore,
                );

                // The field says what counts as no value: an empty keyValue is `{}`, not undefined.
                // So an update that emptied a required keyValue is refused here, like a string.
                if (withoutDefault && field.isEmptyValue(val) && validationMode === ValidationMode.create && field.optional !== true && !field.forbidden) {
                    throw new ValidationError({ path: field.path, message: "This field is required" });
                }

                // Resolve expressions for fields with mode 'resolve'
                if (
                    val !== undefined
                    && typeof val === 'string'
                    && field.expressions?.mode === 'resolve'
                    && hasExpressions(val)
                ) {
                    const resolverContext = {
                        ...Schema._getSystemResolverContext(),
                        ...options?.resolverContext,
                    };
                    val = resolveExpression(val, resolverContext);
                }

                // A DEFAULT that still carries unresolved expressions is no default:
                // the template may reference a frontend-only context (e.g.
                // `currentTenant`), which a server-side create cannot resolve.
                // Storing the raw `{{…}}` string would corrupt the value, so the
                // field simply stays unset. The one exception is `mode: 'store'` —
                // there the template IS the value (e.g. a message template
                // entity), so such a default must survive. Values actually sent
                // by a caller are never dropped here.
                if (
                    val !== undefined
                    && !hasIncomingValue
                    && field.expressions?.mode !== 'store'
                    && containsUnresolvedExpression(val)
                ) {
                    continue;
                }

                if (val !== undefined) {
                    output[fieldName] = val;
                }
            }

            return new BaseCollection(output, this);
        } catch (e) {
            if (e instanceof ValidationError) {
                e.schemaName = this.name;
            }
            throw e;
        }
    }


    /**
     * Validates one field. A validation error of a sensitive field is thrown again without the
     * value, because the error message goes to the system log and back to the client. Field
     * messages can quote the value, so the text is kept only when no value was sent.
     */
    private _validateField(field: Field, options: IValidationOptions, value: unknown, valueBeforeUpdate: unknown): unknown {
        try {
            return field.validate(options, value, valueBeforeUpdate);
        } catch (e) {
            if (!field.sensitive || !(e instanceof ValidationError)) { throw e; }
            const noValue = value === undefined || value === null;
            throw new ValidationError({
                path: e.path,
                type: e.type,
                message: noValue ? e.errorText : "This value is not valid",
                readableOnUi: e.readableOnUi,
            });
        }
    }


    /**
     * Protects a field value that can not be overwritten via update anymore
     *
     * @param {FieldPosition} fieldPath a path of the field to protect. Deep schema fields can be selected by chaining with a dot. e.g. field1.subfield1
     * @memberof Schema
     */
    public protectField(fieldPath: FieldPosition): this {
        const path = fieldPath.split(".");

        // this if clause is separate because FieldBlock should be checked here as well but does not exists yet
        if (this._fields[path[0]]) {
            this._fields[path[0]].protect(path.slice(1, path.length).join("."));
        }
        return this;
    }
    
}