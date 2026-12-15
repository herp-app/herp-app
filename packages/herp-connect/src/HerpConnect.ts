import HerpRestApi from "./api/HerpRestApi.js";
import HerpContent from "./HerpContent.js";
import HerpWebsocketApi from "./api/HerpWebsocketApi.js";
import HerpFormCollaboration from "./HerpFormCollaboration.js";
import { appSafeName } from "herp-types/utils";

export type { RestCacheOptions, RestCallScope, RestGetOptions, RestReadOptions } from "./api/HerpRestApi.js";
export type { ContentUpdateOptions, ContentWriteOptions } from "./HerpContent.js";
import type { RestCacheOptions, RestCallScope } from "./api/HerpRestApi.js";
export { currentTenant, runInTenant } from "./tenantScope.js";

/**
 * @file Entry of herp-connect: the connection to a herp core (signed REST,
 * websocket, content and form collaboration clients) and the tenant scope an
 * app runs a job's work in. `asUser` gives a REST-only connector acting as the
 * user a delegated token names (the token signed with the app's key), and
 * `appApi` a client for another app's api behind the core's proxy.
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
    /** Set by asUser. */
    scope?: RestCallScope;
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
        // A user token is not delegated over websockets; the socket would authenticate as the app.
        if (this._scope.userToken) throw new Error("A user connector reaches herp over REST only — use the app's connector for websockets");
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

    private readonly _scope: RestCallScope;


    /**
     *
     * @param connectionDetails
     * @param options
     */
    constructor(connectionDetails: ConnectionDetails, options?: HerpConnectOptions) {
        this._config = connectionDetails;
        this._scope = options?.scope ?? {};
        this._rest = new HerpRestApi(this._config, options?.cache, this._scope);
        this._content = new HerpContent(this);
        this._formCollaboration = new HerpFormCollaboration(this);
    }

    public clearCache(): void {
        this._rest.clearCache();
    }

    /** A connector acting as the user the token names: its REST calls carry the token, signed with the
     *  app's key; GETs are not cached. Same connection object, so installed credentials stay in effect. */
    public asUser(userToken: string): HerpConnect {
        if (!userToken) throw new Error("asUser needs the user token the core forwarded");
        return new HerpConnect(this._config, { cache: { enabled: false }, scope: { ...this._scope, userToken } });
    }

    /** REST client for another app's api through the core's proxy (`/apps/<safe>/api`), as this connector's identity. */
    public appApi(appName: string): HerpRestApi {
        return new HerpRestApi(this._config, { enabled: false }, { ...this._scope, routePrefix: `/apps/${appSafeName(appName)}/api` });
    }

}
