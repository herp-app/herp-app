import type { IValues } from '../fields/BaseCollection.js';
import type { INodeConfiguration } from './nodes/nodeConfiguration/NodeConfiguration.js';
import type { Hid } from 'herp-types';
import BaseCollection from '../fields/BaseCollection.js';
import NodeConfiguration from './nodes/nodeConfiguration/NodeConfiguration.js';
import NodeConfigurationSchema from './nodes/nodeConfiguration/NodeConfigurationSchema.js';
import WorkflowSchema from './WorkflowSchemas.js';

export interface IWorkflow extends IValues {
    type: 'workflow';
    bundle: string | Hid<"Bundle">;
    name: string;
    label: string;
    description?: string;
    timeout?: number;
    runAsUser?: Hid;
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
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description?: string;

    // workflow specific execution information
    public readonly timeout?: number;
    public readonly runAsUser: Hid;

    // workflow scope
    public readonly scope: Array<NodeConfiguration>;



    constructor(values: IWorkflow, schema: WorkflowSchema) {
        super(values, schema);

        this.type = this.values.type;
        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.timeout = this.values.timeout;
        this.runAsUser = this.values.runAsUser ? String(this.values.runAsUser) as Hid : undefined;
        this.scope = this.values.scope.map((scope) => new NodeConfigurationSchema().build(scope));
    }

    public get schema(): WorkflowSchema {
        return this._schema;
    }

    getValuesSave(): IWorkflow {
        return super.getValuesSave() as IWorkflow;
    }
}
