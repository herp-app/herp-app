
import type { IApp as IAppBase, IAppNodeEndpoint as IAppNodeEndpointBase, IAppPaletteEntryEndpoint, IAppTask, Hid } from "herp-types";
import type { ISchema } from "../../schemas/ISchema.js";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import BaseCollection from "../../fields/BaseCollection.js";
import AppSchema from "./AppSchema.js";

/**
 * @file The record of one app as the api holds it in memory: the values of the app configuration
 * together with its schema. `IApp` is the shared type from herp-types, with the field types the
 * api uses.
 */

/** The shared `node` endpoint contract, narrowed to the API's local ISchema:
 *  the schemas pass through AppSchema.build, so at runtime they are
 *  API field-definition maps (local IField shape). */
export interface IAppNodeEndpoint extends Omit<IAppNodeEndpointBase, "configuration" | "inputs" | "outputs"> {
    configuration?: ISchema;
    inputs?: ISchema;
    outputs?: ISchema;
}

export interface IApp extends OverrideKeys<IAppBase, {
    bundle: string | Hid<"Bundle">;
    endpoints: Array<{ task?: IAppTask; node?: IAppNodeEndpoint; paletteEntry?: IAppPaletteEntryEndpoint }> | undefined;
}> {}



/**
 * An entity that contains data and the schema
 *
 * @export
 * @class App
 * @extends {BaseCollection}
 */
export default class App extends BaseCollection {

    public readonly language: string;
    
    declare protected _schema: AppSchema;
    declare protected _values: IApp;
    public get values(): IApp {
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
    public readonly managed: boolean;
    public readonly image?: string;
    public readonly pullSource?: string;
    public readonly containerId?: string;
    public readonly containerStatus?: string;
    public readonly endpoints: IApp["endpoints"];
    /** The document types the app renders, as its registration packed them. */
    public readonly blocks: IApp["blocks"];


    constructor(values: IApp, schema: AppSchema) {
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
        this.managed = this.values.managed ?? false;
        this.image = this.values.image;
        this.pullSource = this.values.pullSource;
        this.containerId = this.values.containerId;
        this.containerStatus = this.values.containerStatus;
        this.endpoints = this.values.endpoints;
        this.blocks = this.values.blocks;
    }


    public get schema(): AppSchema {
        return this._schema;
    }

    cloneValues(): IApp {
        return super.cloneValues() as IApp;
    }
}