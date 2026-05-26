import type { HerpId, IPermission, ISchema, IValues } from "./types.js";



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
    endpoints?: {
        task?: IServiceTask;
        nodes?: {
            _hid?: HerpId;
            path: string;
            timeout?: number;
            configuration?: ISchema;
            inputs?: any;
            outputs?: any;
        }
    }[];
}

export interface IServiceInstallationData {
    configurations?: Array<
        {
            [key: string]: any;
            type: string;
            name: string;
        }
    >,
    permissions?: Array<Omit<IPermission, "_hid">>;
}

export interface IServiceInstallationResponse {
    installed: boolean;
    user: string;
    password: string;
    apiKey: string;
    apiSecret: string;
}

export interface IMicroserviceTaskResponse<D> {
    data: D;
    percentage?: number;
    done: boolean;
}

export interface IServiceTask {
    name: string;
    title: string;
    path: string;
    confirmDialogTitle?: string;
    confirmDialogText?: string;
    confirmDialogButtonText?: string;
}