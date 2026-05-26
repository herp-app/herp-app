import type { NodeMetaType, Hid } from 'herp-types';
import BaseCollection from '../../../fields/BaseCollection.js';
import type { IValues } from '../../../fields/BaseCollection.js';
import type { INodeTypeMeta } from '../nodeTypes/NodeTypeMeta.js';
import NodeTypeService from '../nodeTypes/NodeTypeService.js';
import NodeConfigurationSchema from './NodeConfigurationSchema.js';

export interface INodeConfiguration<Cnf extends IValues = IValues, Inp extends IValues = IValues> extends IValues {
    id: string;
    positionAbsolute: {
        x: number;
        y: number;
    };
    type: NodeMetaType;
    data: {
        nodeReference: Hid<"NodeTypeMeta"> | INodeTypeMeta;
        configurationData?: Cnf;
        inputData?: Inp;
    }
}

/**
 * This holds the configuration of a node
 *
 * @export
 * @class NodeConfiguration
 * @extends {BaseCollection}
 */
export default class NodeConfiguration<Cnf extends IValues = IValues, Inp extends IValues = IValues> extends BaseCollection {
    declare protected _schema: NodeConfigurationSchema;
    declare protected _values: INodeConfiguration<Cnf, Inp>;
    public get values(): INodeConfiguration<Cnf, Inp> {
        return this._values;
    }

    public readonly nodeReference: Hid<"NodeTypeMeta">;
    public readonly data: INodeConfiguration<Cnf, Inp>['data'];


    constructor(values: INodeConfiguration<Cnf, Inp>, schema: NodeConfigurationSchema) {
        super(values, schema);

        const nodeRef = this.values.data.nodeReference;
        // nodeReference may arrive as a primitive hid string, a populated
        // INodeTypeMeta object, or a legacy String-wrapper instance.
        this.nodeReference = (typeof nodeRef === "string" || nodeRef instanceof String)
            ? String(nodeRef) as Hid<"NodeTypeMeta">
            : String((nodeRef as INodeTypeMeta)._hid ?? "") as Hid<"NodeTypeMeta">;
        this.data = this.values.data;
    }

    public get schema(): NodeConfigurationSchema {
        return this._schema;
    }

    getValuesSave(): INodeConfiguration<Cnf, Inp> {
        return super.getValuesSave() as INodeConfiguration<Cnf, Inp>;
    }

    /**
     * Returns the NodeTypeMeta of this NodeConfiguration
     *
     * @return {*}
     * @memberof NodeConfiguration
     */
    getNodeReference() {
        return NodeTypeService.getInstance().getNodeTypeMetaById(this.nodeReference);
    }
}
