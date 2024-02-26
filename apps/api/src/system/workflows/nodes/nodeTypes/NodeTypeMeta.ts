import BaseCollection, { IValues } from "../../../fields/BaseCollection";
import { ISchema } from "../../../schemas/ISchema";
import NodeTypeMetaSchema from "./NodeTypeMetaSchema";

export type NodeMetaType = 'trigger' | 'action' | 'input' | 'output' | 'microservice' | 'utility';

export interface INodeTypeMeta extends IValues {
    _hid: string;
    type: 'nodeTypeMeta';
    bundle: string;
    name: string;
    label: string;
    nodeType: NodeMetaType;
    configurationSchema?: ISchema;
    inputs?: NodeTypePort;
    outputs?: NodeTypePort;
}

export interface NodeTypePort {
    [key: string]: ISchema;
}

/**
 * A NodeTypeMeta that contains data and the schema
 *
 * @export
 * @class Node
 * @extends {BaseCollection}
 */
export default class NodeTypeMeta extends BaseCollection {
    protected _schema: NodeTypeMetaSchema;
    protected _values: INodeTypeMeta;
    public get values(): INodeTypeMeta {
        return this._values;
    }

    public readonly type: string = 'nodeTypeMeta';
    public readonly bundle: string = 'system';
    public readonly name: string;
    public readonly label: string;
    public readonly configurationSchema: ISchema;
    public readonly inputs: INodeTypeMeta['inputs'];
    public readonly outputs: INodeTypeMeta['outputs'];
    public readonly nodeType: NodeMetaType;

    constructor(values: INodeTypeMeta) {
        super(values, new NodeTypeMetaSchema());

        this.name = this.values.name;
        this.label = this.values.label;
        this.configurationSchema = this.values.configurationSchema;
        this.inputs = this.values.inputs;
        this.outputs = this.values.outputs;
        this.nodeType = this.values.nodeType;
    }

    public get schema() {
        return this._schema;
    }
}
