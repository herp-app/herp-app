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

/**
 * A Schema that handles Microservice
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
            fieldTypes["Field__" + field.fieldType] = field.fieldType;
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




    }

    /**
     *  Builds an Menu instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Menu}
     * @memberof MenuSchema
     */
    build(data: IFieldWidgetType, dataBeforeUpdate?: IValues): FieldWidgetType {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new FieldWidgetType(fieldsValues.values as IFieldWidgetType, this);
    }
}
