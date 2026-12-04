import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IFieldWidget } from './FieldWidget.js';
import type { IFieldReferenceMultiple } from '../fields/fields/FieldReferenceMultiple.js';
import Schema from '../schemas/Schema.js';
import FieldService from '../fields/FieldService.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';
import FieldWidget from './FieldWidget.js';
import FieldReference from '../fields/fields/FieldReference.js';
import FieldUnknown from '../fields/fields/FieldUnknown.js';
import ValidationError, { ValidationErrorType } from '../schemas/ValidationError.js';
import FieldWidgetTypeService from './FieldWidgetTypeService.js';
import FieldMultiple from '../fields/fields/FieldMultiple.js';
import FieldReferenceMultiple from '../fields/fields/FieldReferenceMultiple.js';
import { FEATURE_KEY, typeOfHidOrType } from "herp-types";

/**
 * @file The schema of a field widget config. It builds and checks a widget, its configuration and
 * that the widget type fits the field type of the field it is made for (for a multiple field its
 * items, also of a field the same delivery brings along). Its build passes the
 * validation options on, for example a build without defaults when a configuration is saved back.
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the widget belongs to, and a document of the core holds no such key. A load keeps the key, and
 * an update never changes a stored value.
 */

/**
 * A Schema that handles App
 *
 * @export
 * @class ServiceSchema
 * @extends {Schema}
 */
export default class FieldWidgetSchema extends Schema {
    constructor() {
        super('FieldWidget');

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", FEATURE_KEY)));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));
        this.setField("forField", 
            new FieldReferenceMultiple({
                ...FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "field")).cloneValues() as IFieldReferenceMultiple,
                optional: true,
            })
        );

        this.setField(
            'widgetType',
            new FieldReference({
                type: 'field',
                fieldType: 'reference',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'widgetType',
                label: 'Widget Type',
                reference: {
                    type: "FieldWidgetType" 
                }
            }),
        );

        this.setField("configuration", new FieldUnknown({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "configuration",
            label: "Widget Configuration",
            optional: true,
        }));

    }

    /**
     *  Builds a FieldWidget instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {FieldWidget}
     * @memberof FieldWidgetSchema
     */
    build(data: IFieldWidget, dataBeforeUpdate?: IFieldWidget, options?: ISchemaValidationOptions): FieldWidget {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);

        // Validate configuration based on widgetTypes configurationSchema
        const widgetTypeHid = fieldsValues.values.widgetType.toString();
        const widgetType = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(widgetTypeHid);
        if (!widgetType) {
            // A stale hid or an app widget type that is not registered (yet). A clean error names
            // the type; the bare TypeError this used to produce named nothing.
            throw new ValidationError({
                path: ["widgetType"],
                message: `Unknown widget type ${widgetTypeHid}`,
                type: ValidationErrorType.general,
                schemaName: this.name,
            });
        }
        let widgetValues: IFieldWidget =  fieldsValues.values as IFieldWidget;
        // App-provided types validate against their schema plus the shared options (frame, labels).
        const effectiveSchema = widgetType.effectiveConfigurationSchema;
        if (effectiveSchema && data.configuration) {
            const configurationSchema = new Schema("FieldWidgetConfiguration", {generateHid: false}).setPath(["configuration"]).load(effectiveSchema);
            const configuration = configurationSchema.build(data.configuration, dataBeforeUpdate ? dataBeforeUpdate.configuration : undefined);
            widgetValues.configuration = configuration.values;
        }

        if (fieldsValues.values.forField) {
            // Check if forField type is valid with forFieldOf from FieldWidgetType
            const referencedFieldType = typeOfHidOrType(fieldsValues.values.forField.toString());
            if (widgetType.multiple) {
                // The items of the field: of a registered field, or of one the same delivery brings
                // along and that is not written yet (FieldService.withPendingFields).
                const itemsType = FieldService.getInstance().multipleItemsTypeOf(fieldsValues.values.forField.toString());
                if (referencedFieldType === "Field__multiple" && itemsType === undefined) {
                    throw new ValidationError({
                        path: ["forField"],
                        message: `Referenced Field ${fieldsValues.values.forField.toString()} is not known, so its items cannot be checked against the widget type.`,
                        type: ValidationErrorType.general,
                        schemaName: this.name,
                    });
                }
                if (referencedFieldType !== "Field__multiple" || itemsType !== widgetType.forFieldsOf) {
                    throw new ValidationError({
                        path: ["forField"],   
                        message: `Referenced Field does not match the widgets field type. The widgetType is for Field__multiple with items of ${widgetType.forFieldsOf} types and the referenced field is of type ${referencedFieldType} with items of ${String(itemsType)}`,
                        type: ValidationErrorType.general,
                        schemaName: this.name,
                    });
                }
            }
    
            if (!widgetType.multiple && referencedFieldType !== widgetType.forFieldsOf) {
                throw new ValidationError({
                    path: ["forField"],   
                    message: `Referenced Field does not match the widgets field type. The widgetType is for ${widgetType.forFieldsOf} types and the referenced field is of type ${referencedFieldType};`,
                    type: ValidationErrorType.general,
                    schemaName: this.name,
                });
            }
        }

        return new FieldWidget(widgetValues, this);
    }
}
