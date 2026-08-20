import type { IValues } from "../fields/BaseCollection.js";
import type { FieldPosition, ISchema, ISchemaValidationOptions } from "./ISchema.js";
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
    if (typeof value === "string") return hasExpressions(value);
    if (Array.isArray(value)) return value.some(containsUnresolvedExpression);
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

        this.setField("_hid", new FieldHid({
            type: "field",
            name: "_hid",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "hid",
            label: "hERP ID",
            idType: name,
            optional: !generateHid,
        }));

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
            this.setField(fieldName, getFieldInstance(field));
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
                    })
                }
            }

            let output: IValues = {};

            for (const [fieldName, field] of Object.entries(this._fields)) {
                const hasIncomingValue = !!data && Object.prototype.hasOwnProperty.call(data, fieldName);

                let val =  field.validate(
                    {...options, validationMode},
                    hasIncomingValue ? data![fieldName] : undefined,
                    dataBeforeUpdate && dataBeforeUpdate.hasOwnProperty(fieldName) ? dataBeforeUpdate[fieldName] : undefined,
                );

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
                // field simply stays unset. Values actually sent by a caller are
                // never dropped here.
                if (val !== undefined && !hasIncomingValue && containsUnresolvedExpression(val)) {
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