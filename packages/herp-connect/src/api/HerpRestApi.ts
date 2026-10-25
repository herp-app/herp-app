import { ConnectionDetails } from "../HerpConnect.js";
import axios, { type AxiosResponse } from "axios";
import * as Crypto from "node:crypto";
import { RestApiQueryString } from "herp-types";
import { TENANT_HEADER } from "herp-types/utils";
import NodeCache from "node-cache";
import { currentTenant } from "../tenantScope.js";

/**
 * @file The signed REST client of herp-connect: every call carries the app's
 * HMAC signature, GETs are cached briefly, and every call — read or write —
 * goes to a tenant: the one it names, else the tenant of the work in progress
 * (a workflow node's job, see tenantScope), else the installation's default.
 */

/** Options shared by every call. */
export type RestReadOptions = {
    /**
     * The tenant to read or write in. Left out, the call goes to the tenant of the work in
     * progress (inside a workflow node: the job's) or, outside one, the installation's default.
     * `null` asks for the default tenant on purpose — a shared template a tenant falls back to.
     */
    tenant?: string | null;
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

type RestOptions = RestReadOptions & {
    authentication?: boolean;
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

    /**
     *
     * @param connectionDetails
     */
    constructor(connectionDetails: ConnectionDetails, cacheOptions?: RestCacheOptions) {
        this._config = connectionDetails;
        this._uri = `${connectionDetails.host}:${connectionDetails.port}${connectionDetails.routePrefix ? connectionDetails.routePrefix : ""}`;
        this._cacheEnabled = cacheOptions?.enabled ?? true;
        const ttl = cacheOptions?.ttl ?? 1;
        this._cache = new NodeCache({ stdTTL: ttl, checkperiod: ttl * 2, useClones: false });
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
        
        // Generate a signature using the same method the client would use
        const hmac = Crypto.createHmac('sha256', this._config.apiSecret);
        hmac.update(signingString);
        const signature = hmac.digest('base64');

        return `Signature keyId="${this._config.apiKey}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`;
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
        if (params?.populateLevel) {
            parameters.push("populateByLevel=" + params.populateLevel);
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
    public async get<T>(path: string, params?: RestApiQueryString, options?: RestReadOptions) {
        const queryString = this._toQueryString(params ?? {});
        // The tenant belongs in the cache key: the same path answers differently per tenant, and a
        // shared entry would hand one tenant's records to another.
        const tenant = tenantOfCall(options);
        const cacheKey = (tenant ? `${tenant}|` : "") + path + queryString;

        if (this._cacheEnabled) {
            const cached = this._cache.get<AxiosResponse<T>>(cacheKey);
            if (cached !== undefined) {
                return cached;
            }
        }

        const result = await axios.get<T>(this._uri + path + queryString, {
            headers: {
                Authorization: this._apiSignature("get", this._config.routePrefix + path + queryString),
                ...tenantHeader(options),
            },
        });

        if (this._cacheEnabled) {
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
            headers: {
                Authorization: this._apiSignature("get", this._config.routePrefix + path),
                ...tenantHeader(options),
            },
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
            headers: {
                Authorization: options?.authentication ? "" : this._apiSignature("post", this._config.routePrefix + path),
                ...tenantHeader(options),
            }
        });

        return result;
    }

    public async put<T>(path: string, content: any, options?: RestReadOptions) {
        this._cache.flushAll();
        const result = await axios.put<T>(this._uri + path, content, {
            headers: {
                Authorization: this._apiSignature("put", this._config.routePrefix + path),
                ...tenantHeader(options),
            }
        });

        return result;
    }

    public async delete<T>(path: string, options?: RestReadOptions) {
        this._cache.flushAll();
        const result = await axios.delete<T>(this._uri + path, {
            headers: {
                Authorization: this._apiSignature("delete", this._config.routePrefix + path),
                ...tenantHeader(options),
            }
        });

        return result;
    }

    public clearCache(): void {
        this._cache.flushAll();
    }
}