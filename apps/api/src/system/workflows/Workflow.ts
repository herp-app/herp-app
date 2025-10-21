import type { IValues } from '../fields/BaseCollection.js';
import type { INodeConfiguration } from './nodes/nodeConfiguration/NodeConfiguration.js';
import BaseCollection from '../fields/BaseCollection.js';
import ReferenceValue from '../fields/fields/ReferenceValue.js';
import NodeConfiguration from './nodes/nodeConfiguration/NodeConfiguration.js';
import NodeConfigurationSchema from './nodes/nodeConfiguration/NodeConfigurationSchema.js';
import WorkflowSchema from './WorkflowSchemas.js';

export interface IWorkflow extends IValues {
    type: 'workflow';
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    description?: string;
    timeout?: number;
    runAsUser?: ReferenceValue;
    scope: Array<INodeConfiguration>;
}

/**
 * A Schema that handles workflow data structure
 *
 * @export
 * @class Workflow
 * @extends {BaseCollection}
 */
export default class Workflow extends BaseCollection {
    declare protected _schema: WorkflowSchema;
    declare protected _values: IWorkflow;
    public get values(): IWorkflow {
        return this._values;
    }

    // General information
    public readonly type: string;
    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly description?: string;

    // workflow specific execution information
    public readonly timeout?: number;
    public readonly runAsUser: ReferenceValue;

    // workflow scope
    public readonly scope: Array<NodeConfiguration>;

    

    constructor(values: IWorkflow, schema: WorkflowSchema) {
        super(values, schema);

        this.type = this.values.type;
        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.timeout = this.values.timeout;
        this.runAsUser = this.values.runAsUser;
        this.scope = this.values.scope.map((scope) => new NodeConfigurationSchema().build(scope));
    }

    public get schema(): WorkflowSchema {
        return this._schema;
    }

    getValuesSave(): IWorkflow {
        return super.getValuesSave() as IWorkflow;
    }
}
