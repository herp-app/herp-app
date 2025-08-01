import { HerpId, ISchema, IValues } from "./types";



export interface IMicroservice extends IValues {
    type: "microservice";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    host: string;
    port: number;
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
            inputs?: any;
            outputs?: any;
        },
    ];
}