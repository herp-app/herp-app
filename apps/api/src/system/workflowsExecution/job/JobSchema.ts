import type { IJob } from './Job.js';
import type { IValues } from '../../fields/BaseCollection.js';
import type { IFieldString } from '../../fields/fields/FieldString.js';
import type { IFieldEnumeration } from '../../fields/fields/FieldEnumeration.js';
import type { IFieldDocument } from '../../fields/fields/FieldDocument.js';
import type { IFieldUnknown } from '../../fields/fields/FieldUnknown.js';
import _ from 'lodash';
import Job from './Job.js';
import Schema from '../../schemas/Schema.js';
import FieldString from '../../fields/fields/FieldString.js';
import FieldNumber from '../../fields/fields/FieldNumber.js';
import FieldEnumeration from '../../fields/fields/FieldEnumeration.js';
import FieldDate from '../../fields/fields/FieldDate.js';
import FieldMultiple from '../../fields/fields/FieldMultiple.js';
import FieldReference from '../../fields/fields/FieldReference.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import FieldService from '../../fields/FieldService.js';

/**
 * A Schema that handles Jobs
 *
 * @export
 * @class JobSchema
 * @extends {Schema}
 */
export default class JobSchema extends Schema {
    constructor() {
        super('Job');

        this.setField(
            'type',
            new FieldString({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'string',
                name: 'type',
                label: 'Type',
            }),
        );

        this.setField(
            'bundle',
            new FieldString({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'string',
                name: 'bundle',
                label: 'Bundle',
            }),
        );

        this.setField(
            'workflowId',
            new FieldReference({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'reference',
                name: 'workflowId',
                label: 'Workflow ID',
                reference: {
                    type: 'Workflow',
                },
            }),
        );

        this.setField(
            'priority',
            new FieldNumber({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'number',
                name: 'priority',
                label: 'Priority',
            }),
        );

        this.setField(
            'progress',
            new FieldNumber({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'number',
                name: 'progress',
                label: 'Progress',
            }),
        );

        this.setField(
            'status',
            new FieldEnumeration({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'enumeration',
                name: 'status',
                label: 'Status',
                items: {
                    done: 'done',
                    running: 'running',
                    pending: 'pending',
                    failed: 'failed',
                },
            }),
        );

        this.setField(
            'jobData',
            new FieldString({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'string',
                name: 'jobData',
                label: 'Job Data',
            }),
        );

        this.setField(
            'triggerNodeTypeId',
            new FieldString({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'string',
                name: 'triggerNodeTypeId',
                label: 'Id of the Trigger',
            }),
        );

        this.setField(
            'start',
            new FieldDate({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'date',
                name: 'start',
                label: 'Start',
                optional: true,
            }),
        );

        this.setField(
            'end',
            new FieldDate({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'date',
                name: 'end',
                label: 'End',
                optional: true,
            }),
        );

        this.setField(
            'logs',
            new FieldMultiple({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'multiple',
                name: 'logs',
                label: 'Logs',
                optional: true,
                items: {
                    type: 'field',
                    fieldType: 'document',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'log',
                    label: 'Log',
                    fields: {
                        type: {
                            type: 'field',
                            fieldType: 'enumeration',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'type',
                            label: 'Type',
                            items: {
                                success: 'success',
                                info: 'info',
                                warning: 'warning',
                                error: 'error',
                            },
                        } as IFieldEnumeration,
                        message: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'message',
                            label: 'Message',
                        } as IFieldString,
                        callPath: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'callPath',
                            label: 'Call Path',
                        } as IFieldString,
                        nodeId: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'nodeId',
                            label: 'Node ID',
                        } as IFieldString,
                        data: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'data',
                            label: 'Data',
                            optional: true,
                        } as IFieldUnknown,
                    },
                } as IFieldDocument,
            }),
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
     * @memberof JobSchema
     */
    build(data: IJob, dataBeforeUpdate?: IValues): Job {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Job(fieldsValues.values as IJob, this);
    }
}
