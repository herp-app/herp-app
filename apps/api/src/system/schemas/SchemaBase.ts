import type { IValues } from "../fields/BaseCollection.js";
import type { FieldPath, FieldPosition, ISchema, ISchemaValidationOptions } from "./ISchema.js";
import type Field from "../fields/Field.js";
import BaseCollection from "../fields/BaseCollection.js";
import { ValidationMode } from "./ISchema.js";
import _ from 'lodash';
import ValidationError from "./ValidationError.js";
import { isLabelTemplate, LABEL_FIELD_TEMPLATE } from "../labels/referenceLabelTemplate.js";

/**
 * @file The base class of Schema and SchemaStarter: the fields of a schema, its path, protections
 * and a plain build that hands each field its own value and its stored value. A value is found by
 * an own key only, so data with a key named "hasOwnProperty" builds like any other data.
 */

/**
 *The general schema behavior and base class for the other two schema classes
 *
 * @export
 * @abstract
 * @class SchemaBase
 */

export interface ISchemaOptions {
    generateHid?: boolean;
}


export default abstract class SchemaBase {

    protected _fields: {[key: string]: Field} = {};
    public path: FieldPath = [];
    private _name: string;
    private _referenceLabel: string | undefined;

    constructor(name: string, options?: ISchemaOptions) {
        this._name = name;
    }

    public get name() {
        return this._name;
    }

    /**
     * The template that labels a document of this schema wherever it is
     * referenced (see LabelService). A content schema takes it from the
     * entity's `defaultReferenceLabel`; a config schema may declare its own.
     * Plain text is ignored — it would label every document the same.
     */
    public setReferenceLabel(template: string | undefined): this {
        this._referenceLabel = isLabelTemplate(template) ? template : undefined;
        return this;
    }

    /** The declared template, else the `label` field when the schema has one. */
    public getReferenceLabel(): string | undefined {
        if (this._referenceLabel) { return this._referenceLabel; }
        return this._fields.label ? LABEL_FIELD_TEMPLATE : undefined;
    }


    public get fields() {
        return this._fields;
    }


    /**
     * Clones this instance
     *
     * @return {*}  {this}
     * @memberof SchemaBase
     */
    public clone(): this {
        return _.cloneDeep(this);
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
     * Builds a BaseCollection instance containing this schema and the given data
     *
     * @param {IValues} data a javascript data object with the same structure as this schema
     * @return {*}  {BaseCollection}
     * @memberof SchemaBase
     */
    build(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): BaseCollection {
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

        // validate fields by schema. Own keys are checked with Object.prototype.hasOwnProperty.call,
        // because the data can hold a key named "hasOwnProperty" itself.
        for (const [fieldName, field] of Object.entries(this._fields)) {
            try {
                const val =  field.validate(
                    {...options, validationMode},
                    data && Object.prototype.hasOwnProperty.call(data, fieldName) ? data[fieldName]  : undefined, 
                    dataBeforeUpdate && Object.prototype.hasOwnProperty.call(dataBeforeUpdate, fieldName) ? dataBeforeUpdate[fieldName] : undefined,
                );
                if (val !== undefined) {
                    output[fieldName] = val;
                }
            } catch (e) {
                throw e;
            }
        }

        return new BaseCollection(output, this);
    }


    /**
     * if this schema is a sub schema inside a schema it also needs the path of its position before building or loading the schemas structure.
     *
     * Fields already added are re-stamped: their paths were fixed at
     * `setField` time, so re-positioning a loaded schema (a CACHED sub-schema
     * in particular) would otherwise leave every validation error pointing at
     * the old location.
     *
     * @param {FieldPath} path
     * @return {*}  {Schema}
     * @memberof Field
     */
    public setPath(path: FieldPath): this {
        this.path = path;
        for (const [fieldName, field] of Object.entries(this._fields)) {
            field.setPath([...path, fieldName]);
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
     * Protects a field value that can not be overwritten via update anymore
     *
     * @param {FieldPosition} fieldPath a path of the field to protect. Deep schema fields can be selected by chaining with a dot. e.g. field1.subfield1
     * @memberof Schema
     */
    public protectField(fieldPath: FieldPosition): this {
        const path = fieldPath.split(".");
        this._fields[path[0]].protect(path.slice(1, path.length).join("."));
        return this;
    }

    /**
     * Protects a set of fields their values can not be overwritten via update anymore
     *
     * @param {FieldPosition} fieldPaths a set of paths of the fields to protect. Deep schema fields can be selected by chaining with a dot. e.g. field1.subfield1
     * @memberof Schema
     */
    public protectFields(fieldPaths: Array<FieldPosition>): this {
        for (const fieldPath of fieldPaths) {
            this.protectField(fieldPath);
        }
        return this;
    }

    /** The top-level fields protected on this schema (see {@link protectField}). */
    public getProtectedFields(): Array<string> {
        return Object.entries(this._fields)
            .filter(([, field]) => field.protected)
            .map(([fieldName]) => fieldName);
    }

    public forbidField(fieldPath: FieldPosition) {
        const path = fieldPath.split(".");
        if (this.fields.hasOwnProperty(path[0])) {
            this.fields[path[0]].forbid(path.slice(1, path.length).join("."));
        }
    }
    
}