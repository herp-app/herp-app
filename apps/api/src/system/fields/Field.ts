import type { FieldPath, FieldPosition, IValidationOptions } from "../schemas/ISchema.js";
import type { IField as IFieldBase, IFieldExpressions, IFieldOptions, Hid } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers.js";
import { FEATURE_HID_PREFIX, FEATURE_KEY, hidPattern } from "herp-types";
import Joi from "joi";
import { StorageTypes } from "../../adapters/MongoAdapter.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import BaseCollection from "./BaseCollection.js";
import SchemaBase from "../schemas/SchemaBase.js";
import { BUNDLE_STICKY_INPUT_WIDGET, MACHINE_NAME_INPUT_WIDGET } from "./systemFieldWidgets.js";

/**
 * @file The abstract base of every field type: the configuration all fields share (bundle, name,
 * label, optional/protected/forbidden/sensitive, default widgets, unique/index, expressions), its Joi
 * schema, and the field's path inside its schema. A field also says which validated value counts as
 * no value (`isEmptyValue`), so the required check of a build works for every field type. Its
 * definition keeps all of this, also `expressions`, because a document builds its fields from it.
 * The `prefix` and `suffix` options are texts with context pills, stored as written.
 *
 * A field may also name the feature it belongs to in the key `feature`, the way it names its
 * bundle. The key is in the Joi schema of every field type and it is protected, so an update keeps
 * the stored value. The definition of a field leaves its own key out: a copy of a field inside an
 * entity or a document field belongs to no feature.
 *
 * An inner field that is written inline in a document or a multiple field has no yml of its own,
 * so the key means nothing there. Nothing takes it out. The host keeps the inner definition as its
 * yml holds it, and a document field hands it on in its own definition. If an inner field has a
 * `feature` value that is not a Feature hid, the host field fails to load.
 *
 * An entry of a dynamic document schema is written on a record, not in the tree. It does not take
 * the key (FieldDynamicDocumentSchema).
 */

/** Prefix and suffix of a field keep their context pills as written (`store`): the web resolves
 *  them against the record where the field is shown. */
const AFFIX_EXPRESSIONS: IFieldExpressions = { mode: "store", allowed: ["context"] };

export interface IField<Options = IFieldOptions> extends OverrideKeys<MakeHidOptional<IFieldBase<Options>>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

export interface IFieldPopulated<Options = IFieldOptions> extends OverrideKeys<MakeHidOptional<IFieldBase<Options>>, {
    bundle: string | Hid<"Bundle">;
}> {}


/**
 * A base field containing identical configurations each field must have.
 *
 * @export
 * @abstract
 * @class Field
 * @extends {BaseCollection}
 */
export default abstract class Field extends BaseCollection {
    declare public readonly _hid: HerpId;
    static fieldType: string;
    static fieldInformation: { label: string; description: string };
    public abstract readonly storageType: StorageTypes;
    public readonly bundle: Hid<"Bundle">;
    public readonly name: string;
    public readonly optional: boolean = false;
    public readonly  label: string;
    public readonly  description: string = "";
    protected  _protected: boolean = false;
    public readonly  defaultValue: unknown;
    protected  _path: FieldPath = [];
    protected  _forbidden: boolean = false;
    protected  _sensitive: boolean = false;
    public readonly unique: boolean = false;
    /** Storage index requested for this field (see IField.index); `unique` implies its own. */
    public readonly index: boolean = false;
    public readonly options: IFieldOptions;
    public readonly expressions?: IFieldExpressions;
    // public readonly defaultInputWidget?: ReferenceValue<"FieldWidget">;
    // public readonly defaultDisplayWidget?: ReferenceValue<"FieldWidget">;
    public readonly defaultInputWidget?: string;
    public readonly defaultDisplayWidget?: string;
    declare protected _values: IField;
    public get values(): IField {
        return this._values;
    }

    // Prefix and suffix are texts that may hold context pills, e.g. the code of a referenced
    // record. They are stored as written, the web resolves them where the field is shown.
    static schemaOptions: Joi.ObjectSchema = Joi.object().keys({
        prefix: Joi.string().optional().label("Prefix").meta({ expressions: AFFIX_EXPRESSIONS }),
        suffix: Joi.string().optional().label("Suffix").meta({ expressions: AFFIX_EXPRESSIONS }),
        disabled: Joi.boolean().optional().label("Disabled"),
    }).optional().label("Options");

    // The `bundle` and `name` Joi schema entries embed full widget objects
    // (not just hids) into `meta.defaultInputWidget` to bypass
    // `populateSchemaWidgets`'s ReferenceValue lookup — which can fail
    // silently on systems where the matching FieldWidget record hasn't
    // reached the DB yet — and to guarantee the frontend's WidgetType
    // registry resolves `widgetType` to `FieldReferenceValueSticky` for
    // the bundle picker (remembering the last-chosen bundle in
    // localStorage via `storageKey: "bundle"`). The widget objects
    // themselves live in `./systemFieldWidgets.ts` so this file and
    // `SystemConfigurationService` consume one canonical definition.


    static schemaRaw: Joi.ObjectSchema = Joi.object().keys({
        _hid: Joi.string().pattern(/^[A-Z][A-Za-z_]*\.[a-f0-9]{24}$/).default(() => new HerpId("Field").toString()),
        type: Joi.string().required().label("Type"),
        bundle: Joi.custom((value) => {
            // Bundle is stored as a primitive hid string. Both strings and
            // legacy String-wrapper objects (e.g. the old ReferenceValue)
            // collapse via `String(value)` to the canonical primitive form.
            return String(value);
        }).required().label("Bundle").meta({fieldType: "reference", reference: {type: "Bundle"}, defaultInputWidget: BUNDLE_STICKY_INPUT_WIDGET}),
        // The feature the field belongs to, as the whole hid of a feature. A field without the
        // key is part of the core of its bundle. An empty key (null or "") counts as no key, so a
        // yml with an empty `feature:` still loads.
        feature: Joi.string().pattern(hidPattern(FEATURE_HID_PREFIX)).empty(["", null]).optional().label("Feature").meta({ fieldType: "reference", reference: { type: FEATURE_HID_PREFIX } }),
        name: Joi.string().required().label("Name").meta({defaultInputWidget: MACHINE_NAME_INPUT_WIDGET}),
        fieldType: Joi.string().required().label("Field Type"),
        label: Joi.string().required().label("Label"),
        description: Joi.string().optional().label("Description"),
        optional: Joi.boolean().optional().label("Optional"),
        protected: Joi.boolean().optional().label("Protected").description("Once this field has a value it can not be overwritten anymore"),
        forbidden: Joi.boolean().optional().label("Forbidden").description("The value of the field is not readable by anyone"),
        sensitive: Joi.boolean().optional().label("Sensitive").description("The value is a credential: it is stored and set as usual, but no read hands it out, not even to administrators"),
        defaultValue: Joi.string().optional().label("Default Value"),
        options: Field.schemaOptions,
        defaultInputWidget: Joi.string().pattern(hidPattern("FieldWidget")).optional().label("Default Input Widget").meta({ fieldType: "reference", reference: { type: "FieldWidget" } }),
        defaultDisplayWidget: Joi.string().pattern(hidPattern("FieldWidget")).optional().label("Default DisplayWidget").meta({ fieldType: "reference", reference: { type: "FieldWidget" } }),
        unique: Joi.boolean().optional().label("Unique Values"),
        index: Joi.boolean().optional().label("Index")
            .description("Create a storage index for exact lookups on this field (sync keys, codes, references)"),
        expressions: Joi.object({
            mode: Joi.string().valid('store', 'resolve').required(),
            allowed: Joi.array().items(Joi.string()).required(),
        }).optional().label("Expressions"),
    })
        .id('Field');

    static schema: SchemaBase;


    /**
     * Creates an instance of Field.
     * @param {IField} field  containing the configuration of the field
     * @param {SchemaBase} schema a schema describing the configuration structure ot the field
     * @memberof Field
     */
    constructor (field: IField, schema: SchemaBase) {
        super(field, schema);
        schema.protectField("name");
        schema.protectField("fieldType");
        // A save never changes the feature a field belongs to: an update keeps the stored value.
        schema.protectField(FEATURE_KEY);
        const data = this.schema.build(field).values;
        this._hid = new HerpId(data._hid as string);
        this.bundle = String(field.bundle ?? "") as Hid<"Bundle">;
        this.name = field.name;
        this.optional = data?.optional ? data.optional as boolean : this.optional;
        this.label = data.label as string;
        this.description = data?.description ? data.description as string : undefined;
        this._protected = data?.protected ? data.protected as boolean : false;
        this.defaultValue = data?.defaultValue ? data.defaultValue : undefined;
        this._forbidden = data?.forbidden ? data.forbidden as boolean : undefined;
        this._sensitive = data?.sensitive ? data.sensitive as boolean : undefined;
        this.unique = data?.unique ? data.unique as boolean : undefined;
        this.index = data?.index ? data.index as boolean : undefined;
        this.options = data?.options ? data.options as IField["options"] : undefined;
        this.expressions = data?.expressions ? data.expressions as IFieldExpressions : undefined;
        this.defaultDisplayWidget = this.values.defaultDisplayWidget;
        this.defaultInputWidget = this.values.defaultInputWidget;
    }


    public get path() {
        return this._path;
    }

    /**
     * Whether the field makes its own value when none is given (a hid, a serial, a counter), as
     * opposed to filling in a configured default. A build without defaults still lets it.
     */
    public get generatesValue(): boolean {
        return false;
    }

    /**
     * Whether a validated value counts as no value. The required check of a build reads it. Most
     * fields have no value when it is undefined. A field type that gives back an empty value of its
     * own (a keyValue gives `{}`) says so here.
     */
    public isEmptyValue(value: unknown): boolean {
        return value === undefined;
    }

    public get protected() {
        return this._protected;
    }

    public get forbidden() {
        return this._forbidden;
    }

    /**
     * Whether the value is a credential (a password hash, an api-key secret, a refresh-token hash).
     * It is a declaration only, read by the read mask (PermissionChecker.getNotPermittedFieldPaths)
     * and by `stripSensitive` for the exits that skip the mask. `validate` deliberately ignores it:
     * unlike `forbidden`, a sensitive serial must still be generated and a sensitive password still
     * hashed, and a load for an update must keep the stored value.
     */
    public get sensitive() {
        return this._sensitive;
    }


    /**
     * protects this fields value for future overwrites
     *
     * @param {FieldPosition} [path]
     * @memberof Field
     */
    public protect(path?: FieldPosition): this {
        this._protected = true;
        return this;
    }


    /**
     * Forbid this field to read or update
     *
     * @param {FieldPosition} [path]
     * @memberof Field
     */
    public forbid(path?: FieldPosition) {
        this._forbidden = true;
    }


    /**
     * sets the path of this field and the position inside a schema
     *
     * @param {FieldPath} path
     * @memberof Field
     */
    public setPath(path: FieldPath) {
        this._path = path;
    }


    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof Field
     */
    abstract validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown;

    /**
     * returns the definition of the field. A definition is a object containing all settings of the field. The definition can be loaded by a schema.
     * The key `feature` of the field itself is left out on purpose: the definition is what a schema copies into an entity or a document, and such a copy belongs to no feature.
     *
     * @return {*}  {IField}
     * @memberof Field
     */
    public getDefinition(): IField {
        return {
            _hid: this._hid ? this._hid.toString() : new HerpId("Field").toString(),
            name: this.name,
            label: this.label,
            type: "field",
            fieldType: "",
            bundle: this.bundle,
            description: this.description,
            optional: this.optional,
            protected: this._protected,
            defaultValue: this.defaultValue,
            unique: this.unique,
            index: this.index,
            forbidden: this._forbidden,
            sensitive: this._sensitive,
            options: this.options,
            defaultDisplayWidget: this.defaultDisplayWidget,
            defaultInputWidget: this.defaultInputWidget,
            // A document builds its fields again from these definitions, so the field must keep how it treats expressions.
            expressions: this.expressions,
        };
    }

    cloneValues(): IField {
        return super.cloneValues() as IField;
    }

}