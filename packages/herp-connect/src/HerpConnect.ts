import HerpRestApi from "./api/HerpRestApi.js";
import HerpContent from "./HerpContent.js";
import HerpWebsocketApi from "./api/HerpWebsocketApi.js";
import HerpFormCollaboration from "./HerpFormCollaboration.js";

export type { RestCacheOptions, RestReadOptions } from "./api/HerpRestApi.js";
export type { ContentUpdateOptions } from "./HerpContent.js";
import type { RestCacheOptions } from "./api/HerpRestApi.js";
export { currentTenant, runInTenant } from "./tenantScope.js";

/**
 * @file Entry of herp-connect: the connection to a herp core (signed REST,
 * websocket, content and form collaboration clients) and the tenant scope an
 * app runs a job's work in.
 */

export interface ConnectionDetails {
    host: string;
    port: number;
    routePrefix?: string;
    apiKey: string;
    apiSecret: string;
}

export interface HerpConnectOptions {
    cache?: RestCacheOptions;
}

export default class HerpConnect {

    private _config: ConnectionDetails;
    get config() {
        return this._config;
    }
    set config(config: Partial<ConnectionDetails>) {
        this._config = {
            ...this._config,
            ...config,
        }
    }

    private _rest: HerpRestApi;
    get rest() {
        return this._rest;
    }

    private _websocket?: HerpWebsocketApi;
    get websocket() {
        // Lazy: instantiating the socket.io Manager opens a connection, which
        // REST-only consumers (e.g. CLI tools) should not pay for.
        if (!this._websocket) {
            this._websocket = new HerpWebsocketApi(this._config);
        }
        return this._websocket;
    }

    private _content: HerpContent;
    get content() {
        return this._content;
    }

    private _formCollaboration: HerpFormCollaboration;
    get formCollaboration() {
        return this._formCollaboration;
    }


    /**
     *
     * @param connectionDetails
     * @param options
     */
    constructor(connectionDetails: ConnectionDetails, options?: HerpConnectOptions) {
        this._config = connectionDetails;
        this._rest = new HerpRestApi(this._config, options?.cache);
        this._content = new HerpContent(this);
        this._formCollaboration = new HerpFormCollaboration(this);
    }

    public clearCache(): void {
        this._rest.clearCache();
    }

}
