import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IContext } from './Context.js';
import _ from 'lodash';
import Schema from '../schemas/Schema.js';
import FieldReference from '../fields/fields/FieldReference.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';
import FieldService from '../fields/FieldService.js';
import FieldKeyValue from '../fields/fields/FieldKeyValue.js';
import Context from './Context.js';
import FieldBoolean from '../fields/fields/FieldBoolean.js';

/**
 * @file The schema of a context configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 */

/**
 * A Schema that handles Jobs
 *
 * @export
 * @class JobSchema
 * @extends {Schema}
 */
export default class ContextSchema extends Schema {
    constructor() {
        super('Context');

        this.setField(
            'owner',
            new FieldReference({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'reference',
                name: 'owner',
                label: 'Owner',
                reference: {
                    type: "Content__system__users",
                }
            }),
        );

        this.setField(
            'root',
            new FieldBoolean({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'boolean',
                name: 'root',
                label: 'Is Root',
                description: "A root context means that it is the first level of the hierarchy. It can not have a parent context.",
                defaultValue: false,
                optional: true,
            }),
        );

        this.setField(
            'data',
            new FieldKeyValue({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'keyValue',
                name: 'data',
                label: 'Data',
                optional: true,
                items: {
                    type: 'field',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: 'document',
                    name: 'dataset',
                    label: 'Dataset',
                    fields: {
                        values: {
                            type: 'field',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            fieldType: 'unknown',
                            name: 'valueHid',
                            label: 'Value Hid',
                        },
                        schema: {
                            type: 'field',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            fieldType: 'unknown',
                            name: 'schema',
                            label: 'Schema',
                            optional: true,
                        }
                    }
                }
            })
        );


        // this.setField(
        //     'createdBy',
        //     FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', 'createdBy')),
        // );

        // this.setField(
        //     'createdAt',
        //     FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', 'createdAt')),
        // );

        // this.setField(
        //     'updatedBy',
        //     FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', 'updatedBy')),
        // );

        // this.setField(
        //     'updatedAt',
        //     FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', 'updatedAt')),
        // );
    }

    /**
     * Builds an Job instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Job}
     * @memberof ContextSchema
     */
    build(data: IContext, dataBeforeUpdate?: IContext, options?: ISchemaValidationOptions): Context {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Context(fieldsValues.values as IContext, this);
    }
}
