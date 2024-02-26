import * as _ from 'lodash';
import Schema from '../schemas/Schema';
import FieldReference from '../fields/fields/FieldReference';
import SystemConfigurationService from '../configurations/SystemConfigurationService';
import FieldService from '../fields/FieldService';
import FieldKeyValue from '../fields/fields/FieldKeyValue';
import Context, { IContext } from './Context';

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
                            fieldType: 'schema',
                            name: 'schema',
                            label: 'Schema',
                            optional: true,
                        }
                    }
                }
            })
        );


        this.setField(
            'createdBy',
            FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', 'createdBy')),
        );

        this.setField(
            'createdAt',
            FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', 'createdAt')),
        );

        this.setField(
            'updatedBy',
            FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', 'updatedBy')),
        );

        this.setField(
            'updatedAt',
            FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid('field', 'system', 'updatedAt')),
        );
    }

    /**
     * Builds an Job instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Job}
     * @memberof ContextSchema
     */
    build(data: IContext, dataBeforeUpdate?: IContext): Context {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Context(fieldsValues.values as IContext, this);
    }
}
