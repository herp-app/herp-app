import type { HerpId, ISchema, IValues } from "herp-types";

export interface IApp extends IValues {
    type: "app";
    bundle: string;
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

export interface NodeTypePort {
    [key: string]: ISchema;
}
