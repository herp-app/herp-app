
import type { IMicroservice as IMicroserviceBase, IServiceNodeEndpoint as IServiceNodeEndpointBase, IServiceTask, Hid } from "herp-types";
import type { ISchema } from "../schemas/ISchema.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import MicroserviceSchema from "./MicroserviceSchema.js";

/** The shared `node` endpoint contract, narrowed to the API's local ISchema:
 *  the schemas pass through MicroserviceSchema.build, so at runtime they are
 *  API field-definition maps (local IField shape). */
export interface IServiceNodeEndpoint extends Omit<IServiceNodeEndpointBase, "configuration" | "inputs" | "outputs"> {
    configuration?: ISchema;
    inputs?: ISchema;
    outputs?: ISchema;
}

export interface IMicroservice extends OverrideKeys<IMicroserviceBase, {
    bundle: string | Hid<"Bundle">;
    endpoints: Array<{ task?: IServiceTask; node?: IServiceNodeEndpoint }> | undefined;
}> {}



/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Microservice
 * @extends {BaseCollection}
 */
export default class Microservice extends BaseCollection {

    public readonly language: string;
    
    declare protected _schema: MicroserviceSchema;
    declare protected _values: IMicroservice;
    public get values(): IMicroservice {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly host: string;
    public readonly port: number;
    public readonly frontendURI: string;
    public readonly installationChecksum: string;
    public readonly installed: boolean;
    public readonly version: string;
    public readonly endpoints: IMicroservice["endpoints"];


    constructor(values: IMicroservice, schema: MicroserviceSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.host = this.values.host;
        this.port = this.values.port;
        this.frontendURI = this.values.frontendURI;
        this.installationChecksum = this.values.installationChecksum;
        this.installed = this.values.installed;
        this.version = this.values.version;
        this.endpoints = this.values.endpoints;
    }


    public get schema(): MicroserviceSchema {
        return this._schema;
    }

    cloneValues(): IMicroservice {
        return super.cloneValues() as IMicroservice;
    }
}