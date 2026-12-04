import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from '../fields/BaseCollection.js';
import Schema from '../schemas/Schema.js';
import FieldService from '../fields/FieldService.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';
import FieldEnumeration from '../fields/fields/FieldEnumeration.js';
import type { IFieldWidgetType } from './FieldWidgetType.js';
import FieldWidgetType from './FieldWidgetType.js';
import FieldSchema from '../fields/fields/FieldSchema.js';
import FieldUnknown from '../fields/fields/FieldUnknown.js';
import fields from "../fields/fields/index.js";
import FieldBoolean from '../fields/fields/FieldBoolean.js';
import FieldDocument from '../fields/fields/FieldDocument.js';
import ValidationError, { ValidationErrorType } from '../schemas/ValidationError.js';
import { FEATURE_KEY, fieldTypeOf } from "herp-types";

/**
 * @file The schema of a field widget type config (code and app-provided). It builds and checks a
 * widget type: identity, kind, the field types it is for, its configuration schema and example,
 * flags, frame, label-placement default and the app source, with the
 * entry-path check of app-provided widgets. Its build passes the validation options on, for example
 * a build without defaults when a configuration is saved back.
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the widget type belongs to, and a document of the core holds no such key. A load keeps the key,
 * and an update never changes a stored value.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * A bundle path inside the app's UI root: relative, forward slashes, no `..` segment. It becomes
 * the tail of `/apps/<safeName>/ui/<entry>`, so anything that could escape or restart the path is
 * refused at authoring time rather than resolved to a surprise at load time.
 */
export function isValidWidgetEntry(entry: string): boolean {
    if (!entry || entry.startsWith("/") || entry.includes("\\") || /^[a-z]+:/i.test(entry)) {
        return false;
    }
    return entry.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/**
 * A Schema that handles App
 *
 * @export
 * @class ServiceSchema
 * @extends {Schema}
 */
export default class FieldWidgetTypeSchema extends Schema {
    constructor() {
        super('FieldWidgetType');

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", FEATURE_KEY)));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField(
            'widgetType',
            new FieldEnumeration({
                type: 'field',
                fieldType: 'enumeration',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'widgetType',
                label: 'Widget Type',
                items: {
                    input: "Input",
                    display: "Display",
                }
            }),
        );

        // Get field references out of fields listing
        let fieldTypes: {[key: string]: string} = {};
        for (const field of fields) {
            fieldTypes[fieldTypeOf(field.fieldType)] = field.fieldType;
        }

        this.setField("forFieldsOf", new FieldEnumeration({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "forFieldsOf",
            label: "For Fields of Type",
            description: "Set the Field Type this widget can be applied on.",
            items: fieldTypes,
        }));

        this.setField("configurationSchema", new FieldSchema({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "schema",
            name: "configurationSchema",
            label: "Configuration",
            optional: true,
        }));

        this.setField("exampleConfiguration", new FieldUnknown({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "exampleConfiguration",
            label: "Example Configuration",
            optional: true,
        }));

        this.setField("multiple", new FieldBoolean({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "multiple",
            label: "Multiple",
            description: "If true this widget is only selectable when the field is a children of a multiple field.",
            optional: true,
        }));

        this.setField("systemOnly", new FieldBoolean({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "systemOnly",
            label: "System only",
            description: "If true this widget is reserved for system use and hidden from the widget chooser.",
            optional: true,
        }));

        // The frame the web draws around an app-provided input widget (the widget itself draws
        // none); without it `card` for document fields, else `fieldset`.
        this.setField("frame", new FieldEnumeration({
            type: "field",
            bundle: BUNDLE,
            fieldType: "enumeration",
            name: "frame",
            label: "Frame",
            description: "How the web frames an app-provided input widget: a card with label and description (the document look), or a fieldset (the label above the widget, no visible frame). Default: card for document fields, else fieldset.",
            optional: true,
            items: { card: "Card", fieldset: "Fieldset" },
        }));

        // The type's label-placement default; unset = inherit (the container proposes).
        // No defaults on either key: a default would rewrite every widget type yml at boot.
        this.setField("labelPlacement", new FieldEnumeration({
            type: "field",
            bundle: BUNDLE,
            fieldType: "enumeration",
            name: "labelPlacement",
            label: "Label position",
            description: "Where the label of this widget type sits by default. An instance setting wins.",
            optional: true,
            items: { inherit: "From the container (default)", top: "Top", left: "Left" },
        }));

        // Only app-provided widget types (configuration documents) carry a source; the web loads
        // the bundle at `/apps/<safeName>/ui/<entry>` and takes the component from `export`.
        this.setField("source", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "source",
            label: "Source",
            description: "Where the widget's ESM bundle is served from. Only for widgets provided by an app.",
            optional: true,
            fields: {
                app: {
                    type: "field", bundle: BUNDLE, fieldType: "reference", name: "app", label: "App",
                    description: "The app that serves the bundle.",
                    reference: { type: "App" },
                },
                entry: {
                    type: "field", bundle: BUNDLE, fieldType: "string", name: "entry", label: "Entry",
                    description: "Bundle path relative to the app's UI root, e.g. widgets/price.js",
                },
                export: {
                    type: "field", bundle: BUNDLE, fieldType: "string", name: "export", label: "Export",
                    description: "Name of the module export holding the component; default when empty.",
                    optional: true,
                },
            },
        }));
    }

    /**
     *  Builds an Menu instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Menu}
     * @memberof MenuSchema
     */
    build(data: IFieldWidgetType, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): FieldWidgetType {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        const values = fieldsValues.values as IFieldWidgetType;

        const entry = values.source?.entry;
        if (entry !== undefined && !isValidWidgetEntry(String(entry))) {
            throw new ValidationError({
                path: ["source", "entry"],
                message: `Widget entry "${String(entry)}" must be a relative path inside the app's UI root (no leading slash, no ".." segment)`,
                type: ValidationErrorType.general,
                schemaName: this.name,
            });
        }

        return new FieldWidgetType(values, this);
    }
}
