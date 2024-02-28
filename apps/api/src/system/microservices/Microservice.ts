
import BaseCollection, { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { ISchema } from "../schemas/ISchema";
import HerpId from "../utils/idProvider/IdProvider";
import { NodeTypePort } from "../workflows/nodes/nodeTypes/NodeTypeMeta";
import MicroserviceSchema from "./MicroserviceSchema";


export interface IMicroservice extends IValues {
    type: "microservice";
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    host: string;
    frontendURI?: string;
    installationChecksum?: string;
    installed?: boolean;
    version: string;
    endpoints: [
        {
            _hid?: HerpId;
            path: string;
            timeout?: number;
            configuration?: ISchema;
            inputs?: NodeTypePort;
            outputs?: NodeTypePort;
        },
    ];
}


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Microservice
 * @extends {BaseCollection}
 */
export default class Microservice extends BaseCollection {

    public readonly language: string;
    
    protected _schema: MicroserviceSchema;
    protected _values: IMicroservice;
    public get values(): IMicroservice {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly host: string;
    public readonly frontendURI: string;
    public readonly installationChecksum: string;
    public readonly installed: boolean;
    public readonly version: string;
    public readonly endpoints: IMicroservice["endpoints"];


    constructor(values: IMicroservice, schema: MicroserviceSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.host = this.values.host;
        this.frontendURI = this.values.frontendURI;
        this.installationChecksum = this.values.installationChecksum;
        this.installed = this.values.installed;
        this.version = this.values.version;
        this.endpoints = this.values.endpoints;
    }


    public get schema(): MicroserviceSchema {
        return this._schema;
    }

    getValuesSave(): IMicroservice {
        return super.getValuesSave() as IMicroservice;
    }
}