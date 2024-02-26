import BaseCollection, { IValues } from '../../../fields/BaseCollection';
import ReferenceValue from '../../../fields/fields/ReferenceValue';
import NodeTypeService from '../nodeTypes/NodeTypeService';
import NodeConfigurationSchema from './NodeConfigurationSchema';

export interface INodeConfiguration extends IValues {
    name: string;
    nodeReference: ReferenceValue<"NodeTypeMeta">;
    configuration: { [key: string]: unknown };
    from: Array<{
        address: ReferenceValue;
        source: string;
        destination: string;
    }>;
    to: Array<{
        address: ReferenceValue;
        source: string;
        destination: string;
    }>;
}

/**
 * This holds the configuration of a node
 *
 * @export
 * @class NodeConfiguration
 * @extends {BaseCollection}
 */
export default class NodeConfiguration extends BaseCollection {
    protected _schema: NodeConfigurationSchema;
    protected _values: INodeConfiguration;
    public get values(): INodeConfiguration {
        return this._values;
    }

    public readonly name: string;
    public readonly nodeReference: ReferenceValue<"NodeTypeMeta">;
    public readonly configuration: INodeConfiguration['configuration'];
    public readonly from: INodeConfiguration['from'];
    public readonly to: INodeConfiguration['to'];

    constructor(values: INodeConfiguration, schema: NodeConfigurationSchema) {
        super(values, schema);

        this.name = this.values.name;
        this.nodeReference = this.values.nodeReference;
        this.configuration = this.values.configuration;
        this.from = this.values.from ? this.values.from : [];
        this.to = this.values.to ? this.values.to : [];
    }

    public get schema(): NodeConfigurationSchema {
        return this._schema;
    }

    getValuesSave(): INodeConfiguration {
        return super.getValuesSave() as INodeConfiguration;
    }

    /**
     * Returns the NodeTypeMeta of this NodeConfiguration
     *
     * @return {*}
     * @memberof NodeConfiguration
     */
    getNodeReference() {
        return NodeTypeService.getInstance().getNodeTypeMetaById(this.nodeReference.toString());
    }
}
