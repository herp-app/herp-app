import { ConnectionDetails } from "../HerpConnect.js";
import axios, { type AxiosResponse } from "axios";
import * as Crypto from "node:crypto";
import { RestApiQueryString } from "herp-types";
import { APP_USER_TOKEN_HEADER, TENANT_HEADER } from "herp-types/utils";
import NodeCache from "node-cache";
import { currentTenant } from "../tenantScope.js";

/**
 * @file The signed REST client of herp-connect: every call carries the app's
 * HMAC signature, GETs are cached briefly (a single GET can skip it), and every call — read or write —
 * goes to a tenant: the one it names, else the tenant of the work in progress
 * (a workflow node's job, see tenantScope), else the installation's default.
 * A call scope (HerpConnect.asUser / appApi) adds the delegated user token the
 * core forwarded — sent and covered by the signature — or another route prefix,
 * `/apps/<safe>/api` for another app behind the core's proxy. A read builds its query string
 * under the parameter names the core's REST routes accept. Every call takes an optional abort
 * `signal` that closes its HTTP request.
 */

/** Options shared by every call. */
export type RestReadOptions = {
    /**
     * The tenant to read or write in. Left out, the call goes to the tenant of the work in
     * progress (inside a workflow node: the job's) or, outside one, the installation's default.
     * `null` asks for the default tenant on purpose — a shared template a tenant falls back to.
     */
    tenant?: string | null;
    /**
     * Ends the call when it fires: the HTTP request is closed and the call rejects with axios'
     * cancel error. A signal that has already fired sends no request. What the server did with a
     * request it already received is not undone.
     */
    signal?: AbortSignal;
};

/** The tenant a call goes to, or nothing for the installation's default. */
function tenantOfCall(options?: RestReadOptions): string | undefined {
    if (options?.tenant === null) return undefined;
    return options?.tenant || currentTenant();
}

/** The tenant header of a call, or nothing when it goes to the default tenant. */
function tenantHeader(options?: RestReadOptions): Record<string, string> {
    const tenant = tenantOfCall(options);
    return tenant ? { [TENANT_HEADER]: tenant } : {};
}

/** Options of a GET. */
export type RestGetOptions = RestReadOptions & {
    /**
     * `false` reads past the cache and does not put the answer in it: for an answer that has to be
     * fresh or must not stay in memory, like the app's own settings with its secrets.
     */
    cache?: boolean;
};

type RestOptions = RestReadOptions & {
    authentication?: boolean;
}

/** What a connector view adds to every call (HerpConnect.asUser / appApi). */
export interface RestCallScope {
    /** The delegated user token the core forwarded; sent and signed with every call. */
    userToken?: string;
    /** Replaces connection.routePrefix — `/apps/<safe>/api` reaches another app through the core's proxy. */
    routePrefix?: string;
}

export interface RestCacheOptions {
    /** Enable or disable the GET request cache. Default: true */
    enabled?: boolean;
    /** Time-to-live in seconds. Default: 1 */
    ttl?: number;
}

export default class HerpRestApi {

    private _config: ConnectionDetails;
    private _uri: string;
    private _cache: NodeCache;
    private _cacheEnabled: boolean;
    private readonly _scope: RestCallScope;

    /**
     *
     * @param connectionDetails kept by reference: credentials an install writes into it in place
     * apply to every client built on it
     * @param scope what every call adds (a user token, another route prefix)
     */
    constructor(connectionDetails: ConnectionDetails, cacheOptions?: RestCacheOptions, scope: RestCallScope = {}) {
        this._config = connectionDetails;
        this._scope = scope;
        this._uri = `${connectionDetails.host}:${connectionDetails.port}${scope.routePrefix ?? connectionDetails.routePrefix ?? ""}`;
        this._cacheEnabled = cacheOptions?.enabled ?? true;
        const ttl = cacheOptions?.ttl ?? 1;
        // Without caching no housekeeping timer: it re-arms itself for good, and asUser/appApi build
        // an uncached client per call.
        this._cache = new NodeCache({ stdTTL: ttl, checkperiod: this._cacheEnabled ? ttl * 2 : 0, useClones: false });
    }


    /**
     * Creates an api signature string to get authentication on rest and socket connections
     * @param method 
     * @param path 
     * @returns 
     */
    private _apiSignature(method: "get" | "post" | "put" | "delete", path: string): string {
        // Form the signing string from the request data
        const signingString = `(request-target): ${method} ${path}\nhost: ${this._config.host.replace("http://", "").replace("https://", "") + ":" + this._config.port}`;
        // A user token is covered by the signature (the core takes it only then); without one the
        // signature is exactly what it always was.
        const userToken = this._scope.userToken;
        const signedString = userToken ? `${signingString}\n${APP_USER_TOKEN_HEADER}: ${userToken}` : signingString;
        const signedHeaders = userToken ? `(request-target) host ${APP_USER_TOKEN_HEADER}` : "(request-target) host";

        // Generate a signature using the same method the client would use
        const hmac = Crypto.createHmac('sha256', this._config.apiSecret);
        hmac.update(signedString);
        const signature = hmac.digest('base64');

        return `Signature keyId="${this._config.apiKey}",algorithm="hmac-sha256",headers="${signedHeaders}",signature="${signature}"`;
    }

    /** The path as the core sees it — the route prefix included — which the signature covers. */
    private _signedPath(path: string): string {
        return (this._scope.routePrefix ?? this._config.routePrefix ?? "") + path;
    }

    /** The headers of a call: its signature (unless `sign` is false), its tenant and the scope's user token. */
    private _headers(method: "get" | "post" | "put" | "delete", signedPath: string, options?: RestReadOptions, sign = true): Record<string, string> {
        return {
            Authorization: sign ? this._apiSignature(method, signedPath) : "",
            ...tenantHeader(options),
            ...(this._scope.userToken ? { [APP_USER_TOKEN_HEADER]: this._scope.userToken } : {}),
        };
    }

    // Values are percent-encoded HERE so the query string is byte-identical in
    // the sent URL and in the signed (request-target): axios leaves an already
    // encoded string untouched, while a raw one it would re-encode (spaces,
    // umlauts, quotes) — breaking the HMAC signature exactly for filters that
    // contain such characters.
    private _toQueryString(params: RestApiQueryString): string {
        let parameters: string[] = [];
        if (params?.populate) {
            parameters = [...parameters, ...Array.isArray(params.populate) ? params.populate.map(p => "populate=" + encodeURIComponent(p)) : ["populate=" + encodeURIComponent(params.populate)]];
        }
        if (params?.limit) {
            parameters.push("limit=" + params.limit);
        }
        if (params?.skip) {
            parameters.push("skip=" + params.skip);
        }
        if (params?.sort) {
            parameters.push("sort=" + encodeURIComponent(params.sort));
        }
        if (params?.filter) {
            parameters.push("filter=" + encodeURIComponent(params.filter));
        }
        // The content routes accept "populateLevel"; their querystring schema drops any
        // other key without an error, so a different name would silently never populate.
        if (params?.populateLevel) {
            parameters.push("populateLevel=" + params.populateLevel);
        }

        const pathWithParams = (parameters.length > 0 ? "?" + parameters.join("&") : "");

        return pathWithParams;
    }


    /**
     * Generic get method to fetch any endpoint.
     *
     * It reads in the call's tenant (the `X-Tenant` header, see {@link RestReadOptions}) — what an
     * app needs whenever it acts for a job: the templates, settings or records it looks up are
     * the tenant's, not the first one that was created.
     */
    public async get<T>(path: string, params?: RestApiQueryString, options?: RestGetOptions) {
        const queryString = this._toQueryString(params ?? {});
        // The tenant belongs in the cache key: the same path answers differently per tenant, and a
        // shared entry would hand one tenant's records to another.
        const tenant = tenantOfCall(options);
        const cacheKey = (tenant ? `${tenant}|` : "") + path + queryString;
        const useCache = this._cacheEnabled && options?.cache !== false;

        if (useCache) {
            const cached = this._cache.get<AxiosResponse<T>>(cacheKey);
            if (cached !== undefined) {
                return cached;
            }
        }

        const result = await axios.get<T>(this._uri + path + queryString, {
            headers: this._headers("get", this._signedPath(path + queryString), options),
            signal: options?.signal,
        });

        if (useCache) {
            this._cache.set(cacheKey, result);
        }

        return result;
    }

    /**
     * Fetch raw binary bytes from an endpoint (e.g. asset blobs / previews).
     * Unlike {@link get} the response is returned as a Buffer with its content
     * type rather than parsed JSON, and it is never cached.
     */
    public async getBinary(path: string, options?: RestReadOptions): Promise<{ data: Buffer; contentType?: string }> {
        const result = await axios.get<ArrayBuffer>(this._uri + path, {
            responseType: "arraybuffer",
            headers: this._headers("get", this._signedPath(path), options),
            signal: options?.signal,
        });

        const contentType = result.headers["content-type"];
        return {
            data: Buffer.from(result.data),
            contentType: typeof contentType === "string" ? contentType : undefined,
        };
    }

    public async post<T>(path: string, content: any, options?: RestOptions) {
        this._cache.flushAll();
        const result = await axios.post<T>(this._uri + path, content, {
            headers: this._headers("post", this._signedPath(path), options, !options?.authentication),
            signal: options?.signal,
        });

        return result;
    }

    public async put<T>(path: string, content: any, options?: RestReadOptions) {
        this._cache.flushAll();
        const result = await axios.put<T>(this._uri + path, content, {
            headers: this._headers("put", this._signedPath(path), options),
            signal: options?.signal,
        });

        return result;
    }

    public async delete<T>(path: string, options?: RestReadOptions) {
        this._cache.flushAll();
        const result = await axios.delete<T>(this._uri + path, {
            headers: this._headers("delete", this._signedPath(path), options),
            signal: options?.signal,
        });

        return result;
    }

    public clearCache(): void {
        this._cache.flushAll();
    }
}