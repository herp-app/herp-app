import type { INodeTypeMeta as INodeTypeMetaBase, NodeMetaType } from "herp-types";
import type { ISchema } from "../../../schemas/ISchema.js";
import type { OverrideKeys } from "../../../utils/TypescriptHelpers.js";
import type ReferenceValue from "../../../fields/fields/ReferenceValue.js";
import BaseCollection from "../../../fields/BaseCollection.js";
import NodeTypeMetaSchema from "./NodeTypeMetaSchema.js";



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
    declare protected _schema: NodeTypeMetaSchema;
    declare protected _values: INodeTypeMeta;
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
