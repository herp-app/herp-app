import type { HerpId, IPermission, ISchema, IValues } from "./types.js";
import type { IServiceMigration } from "./IMigration.js";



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
    /** Ensure migrations the service ships; the core applies them via MigrationService at install. */
    migrations?: Array<IServiceMigration>;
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

/** Payload returned by a microservice's auto-registered GET /health. */
export interface IServiceHealth {
    status: "ok";
    name: string;
    version: string;
    /** Process uptime in seconds. */
    uptime: number;
    timestamp: string;
}

/** API → UI shape for an on-demand health probe of a registered service.
 *  `online: false` carries a human-readable `message` describing why the
 *  probe failed (unreachable, timeout, bad status). */
export interface IMicroserviceHealthStatus {
    online: boolean;
    message?: string;
    health?: IServiceHealth;
    checkedAt: string;
}

export interface IServiceTask {
    name: string;
    title: string;
    path: string;
    confirmDialogTitle?: string;
    confirmDialogText?: string;
    confirmDialogButtonText?: string;
}