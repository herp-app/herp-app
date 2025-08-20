import { INodeTypeMeta as INodeTypeMetaBase, NodeMetaType } from "herp-types";
import BaseCollection from "../../../fields/BaseCollection";
import { ISchema } from "../../../schemas/ISchema";
import NodeTypeMetaSchema from "./NodeTypeMetaSchema";
import { OverrideKeys } from "../../../utils/TypescriptHelpers";
import ReferenceValue from "../../../fields/fields/ReferenceValue";



export interface INodeTypeMeta extends OverrideKeys<INodeTypeMetaBase, {
    bundle: string | ReferenceValue<"Bundle">;
    configurationSchema: ISchema;
    staticInputs?: ISchema;
    staticOutputs?: ISchema;
}> {}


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
    public readonly staticInputs: INodeTypeMeta['staticInputs'];
    public readonly staticOutputs: INodeTypeMeta['staticOutputs'];
    public readonly nodeType: NodeMetaType;

    constructor(values: INodeTypeMeta) {
        super(values, new NodeTypeMetaSchema());

        this.name = this.values.name;
        this.label = this.values.label;
        this.configurationSchema = this.values.configurationSchema;
        this.staticInputs = this.values.staticInputs;
        this.staticOutputs = this.values.staticOutputs;
        this.nodeType = this.values.nodeType;
    }

    public get schema() {
        return this._schema;
    }
}
