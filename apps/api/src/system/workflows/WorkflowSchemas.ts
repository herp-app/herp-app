import type { IValues } from "../fields/BaseCollection.js";
import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { IWorkflow } from "./Workflow.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import FieldNumber from "../fields/fields/FieldNumber.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldService from "../fields/FieldService.js";
import Schema from "../schemas/Schema.js";
import NodeConfigurationSchema from "./nodes/nodeConfiguration/NodeConfigurationSchema.js";
import Workflow from "./Workflow.js";

/**
 * A Schema that handles workflows
 *
 * @export
 * @class WorkflowSchema
 * @extends {Schema}
 */
export default class WorkflowSchema extends Schema {

    constructor() {
        super("Workflow");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));


        this.setField("timeout", new FieldNumber({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: 'timeout',
            label: "Timeout",
            description: "The maximum time which this workflow can run before it will be aborted in seconds",
            optional: true,
            options: {
                _hid: "",
                suffix: "seconds"
            }
        }));

        this.setField("runAsUser", new FieldReference({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: 'runAsUser',
            label: "Run as User",
            description: "The user which runs this workflow",
            optional: true,
            reference: {
                type: "Content__system__users",
            },
        }));

        this.setField("scope", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "scope",
            label: "Scope",
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                name: "node",
                label: "Node",
                fields: new NodeConfigurationSchema().getDefinition(),
            } as IFieldDocument,
        }));

        this.setField("edges", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "edges",
            label: "Edges",
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                name: "node",
                label: "Node",
                fields: {
                    id: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: 'id',
                        label: "Edge ID",
                    },
                    target: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: 'target',
                        label: "Target ID",
                    },
                    source: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: 'source',
                        label: "Source ID",
                    },
                }
            } as IFieldDocument,
        }));
    }

    /**
     *  Builds an workflow instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Workflow}
     * @memberof WorkflowSchema
     */
    build(data: IWorkflow, dataBeforeUpdate?: IValues): Workflow {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Workflow(fieldsValues.values as IWorkflow, this);
    }
}