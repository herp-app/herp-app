import * as Crypto from "node:crypto";
import { Readable } from "node:stream";
import axios from "axios";
import { signatureHeader } from "./auth.js";
import type { IApiConnection, IPrincipalCredentials } from "./types.js";

/**
 * @file Client of herp's generic content, asset and asset type endpoints, signed with the end
 * user's api key. Content lists larger than herp's cap per request are loaded page by page.
 */

/** Loose record values as returned by the generic content endpoints. */
export type ApiRecord = Record<string, unknown>;

/** The most records herp hands out per content list request (the cap of its content route). */
export const HERP_PAGE_SIZE = 500;

export interface IListResponse {
    data: Array<ApiRecord>;
    length: number;
}

/** herp API failure with the upstream HTTP status (drives the DAV status). */
export class ApiError extends Error {
    public readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

export interface IBlobResponse {
    status: number;
    stream: Readable;
    headers: Record<string, string>;
}

const PASSTHROUGH_BLOB_HEADERS = [
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
    "content-disposition",
];

/**
 * Client of the EXISTING generic herp endpoints (`/api/content/…`,
 * `/api/assets/…`, `/api/asset-types/…`) — the WebDAV feature adds nothing
 * to the API. Every request is HMAC-signed with the END USER's api key, so
 * the herp Provider layer enforces that user's permissions; this app
 * holds no privileges of its own.
 */
export default class HerpApi {
    private readonly _connection: IApiConnection;
    private readonly _baseUrl: string;
    private readonly _prefix: string;

    constructor(connection: IApiConnection) {
        this._connection = connection;
        this._prefix = connection.routePrefix ?? "";
        this._baseUrl = `${connection.host}:${connection.port}`;
    }

    // ── Principal ────────────────────────────────────────────────────────

    /** The user behind the caller's api key (`GET /api/users/info`). */
    public async getUserInfo(credentials: IPrincipalCredentials): Promise<ApiRecord> {
        const response = await this._json<{ user: ApiRecord }>(credentials, "get", "/users/info");
        return response.user;
    }

    // ── Content ──────────────────────────────────────────────────────────

    /**
     * The records of an entity, up to `limit`, in the order of `sort` (herp's own order without
     * it). herp hands out at most HERP_PAGE_SIZE records per request, so a larger limit is fetched
     * page by page, every page with the same sort. A record that moved between two pages (changed
     * while they load) is kept once. `length` is herp's count of all matching records.
     */
    public async listContent(
        credentials: IPrincipalCredentials,
        bundle: string,
        entity: string,
        args: { filter?: Record<string, unknown>; sort?: Record<string, 1 | -1>; limit?: number; tenant?: string },
    ): Promise<IListResponse> {
        const page = (limit: number | undefined, skip: number): Promise<IListResponse> => {
            const params: Array<string> = [];
            if (limit !== undefined) params.push(`limit=${limit}`);
            if (skip > 0) params.push(`skip=${skip}`);
            if (args.filter) params.push(`filter=${encodeURIComponent(JSON.stringify(args.filter))}`);
            if (args.sort) params.push(`sort=${encodeURIComponent(JSON.stringify(args.sort))}`);
            const query = params.length > 0 ? `?${params.join("&")}` : "";
            const path = `/content/${encodeURIComponent(bundle)}/${encodeURIComponent(entity)}${query}`;
            return this._json<IListResponse>(credentials, "get", path, undefined, args.tenant);
        };

        if (args.limit === undefined) {
            return page(undefined, 0);
        }
        const data: Array<ApiRecord> = [];
        const seen = new Set<string>();
        let skip = 0;
        let length = 0;
        while (skip < args.limit) {
            const size = Math.min(HERP_PAGE_SIZE, args.limit - skip);
            const response = await page(size, skip);
            length = response.length;
            for (const record of response.data) {
                const hid = typeof record._hid === "string" ? record._hid : undefined;
                if (hid && seen.has(hid)) continue;
                if (hid) seen.add(hid);
                data.push(record);
            }
            skip += response.data.length;
            if (response.data.length < size || skip >= response.length) break;
        }
        return { data, length };
    }

    public async getContent(credentials: IPrincipalCredentials, bundle: string, entity: string, id: string, tenant?: string): Promise<ApiRecord> {
        const path = `/content/${encodeURIComponent(bundle)}/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`;
        return this._json<ApiRecord>(credentials, "get", path, undefined, tenant);
    }

    /**
     * Effective runtime schema of a `dynamicDocumentSchema` field on one
     * record — its own entries composed with whatever it inherits (the API
     * resolves the chain, e.g. product ← product type).
     */
    public async getEffectiveSchema(
        credentials: IPrincipalCredentials,
        bundle: string,
        entity: string,
        id: string,
        fieldName: string,
        tenant?: string,
    ): Promise<Record<string, unknown>> {
        const path = `/content/${encodeURIComponent(bundle)}/${encodeURIComponent(entity)}/${encodeURIComponent(id)}/schema/${encodeURIComponent(fieldName)}`;
        const response = await this._json<{ schema?: Record<string, unknown> }>(credentials, "get", path, undefined, tenant);
        return response.schema && typeof response.schema === "object" ? response.schema : {};
    }

    public async updateContent(
        credentials: IPrincipalCredentials,
        bundle: string,
        entity: string,
        id: string,
        values: Record<string, unknown>,
        tenant?: string,
    ): Promise<ApiRecord> {
        const path = `/content/${encodeURIComponent(bundle)}/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`;
        return this._json<ApiRecord>(credentials, "put", path, {
            data: JSON.stringify(values),
            contentType: "application/json",
        }, tenant);
    }

    // ── Feedback channels ────────────────────────────────────────────────

    /** Notify the calling user (herp bell) — delivered via their personal
     *  role by the API. Recipient defaults to the caller, so no user hid. */
    public async notifyUser(
        credentials: IPrincipalCredentials,
        input: { message: string; severity?: string; title?: string; source?: Record<string, unknown> },
    ): Promise<void> {
        await this._json<unknown>(credentials, "post", "/notifications/user", {
            data: JSON.stringify(input),
            contentType: "application/json",
        });
    }

    /** Write a line into herp's system log (visible in the admin log UI). */
    public async systemLog(
        credentials: IPrincipalCredentials,
        input: { message: string; variant: string; category?: string; details?: string },
    ): Promise<void> {
        await this._json<unknown>(credentials, "post", "/system-log-messages", {
            data: JSON.stringify({
                message: input.message,
                variant: input.variant,
                category: input.category ?? "webdav",
                details: input.details,
                source: "server",
                timestamp: new Date().toISOString(),
            }),
            contentType: "application/json",
        });
    }

    // ── Assets ───────────────────────────────────────────────────────────

    public async getAsset(credentials: IPrincipalCredentials, hid: string, tenant?: string): Promise<ApiRecord> {
        return this._json<ApiRecord>(credentials, "get", `/assets/${encodeURIComponent(hid)}`, undefined, tenant);
    }

    /** AssetTypes are tenant-independent config — no tenant scoping needed. */
    public async getAssetType(credentials: IPrincipalCredentials, hid: string): Promise<ApiRecord> {
        return this._json<ApiRecord>(credentials, "get", `/asset-types/${encodeURIComponent(hid)}`);
    }

    public async uploadAsset(
        credentials: IPrincipalCredentials,
        assetTypeHid: string,
        filename: string,
        mimeType: string,
        data: Readable,
        tenant?: string,
    ): Promise<ApiRecord> {
        const body = multipartBody(data, filename, mimeType, { assetType: assetTypeHid });
        return this._json<ApiRecord>(credentials, "post", "/assets", {
            data: body.stream,
            contentType: body.contentType,
        }, tenant);
    }

    public async replaceAssetBytes(
        credentials: IPrincipalCredentials,
        hid: string,
        filename: string,
        mimeType: string,
        data: Readable,
        tenant?: string,
    ): Promise<ApiRecord> {
        const body = multipartBody(data, filename, mimeType);
        return this._json<ApiRecord>(credentials, "put", `/assets/${encodeURIComponent(hid)}`, {
            data: body.stream,
            contentType: body.contentType,
        }, tenant);
    }

    public async deleteAsset(credentials: IPrincipalCredentials, hid: string, tenant?: string): Promise<void> {
        await this._json<ApiRecord>(credentials, "delete", `/assets/${encodeURIComponent(hid)}`, undefined, tenant);
    }

    /** Stream the blob bytes of an asset, forwarding the client's Range. */
    public async blobStream(credentials: IPrincipalCredentials, assetHid: string, range?: string, tenant?: string): Promise<IBlobResponse> {
        const pathWithPrefix = `${this._prefix}/assets/${encodeURIComponent(assetHid)}/blob`;

        const response = await axios<Readable>({
            method: "get",
            url: this._baseUrl + pathWithPrefix,
            headers: {
                Authorization: signatureHeader(credentials, this._connection, "get", pathWithPrefix),
                ...(range ? { Range: range } : {}),
                ...(tenant ? { "X-Tenant": tenant } : {}),
            },
            responseType: "stream",
            validateStatus: () => true,
        });

        if (response.status >= 400) {
            response.data.destroy();
            throw new ApiError(response.status, `Blob request failed with ${response.status}`);
        }

        const headers: Record<string, string> = {};
        for (const name of PASSTHROUGH_BLOB_HEADERS) {
            const value = response.headers[name];
            if (typeof value === "string") headers[name] = value;
        }
        return { status: response.status, stream: response.data, headers };
    }

    // ── Shared ───────────────────────────────────────────────────────────

    private async _json<T>(
        credentials: IPrincipalCredentials,
        method: "get" | "put" | "post" | "delete",
        path: string,
        body?: { data: Readable | string; contentType: string },
        tenant?: string,
    ): Promise<T> {
        const pathWithPrefix = this._prefix + path;

        const response = await axios<T>({
            method,
            url: this._baseUrl + pathWithPrefix,
            headers: {
                Authorization: signatureHeader(credentials, this._connection, method, pathWithPrefix),
                ...(body ? { "Content-Type": body.contentType } : {}),
                ...(tenant ? { "X-Tenant": tenant } : {}),
            },
            data: body?.data,
            maxBodyLength: Infinity,
            validateStatus: () => true,
        });

        if (response.status >= 400) {
            const message = this._errorMessage(response.data);
            throw new ApiError(response.status, message ?? `herp API responded with ${response.status}`);
        }
        return response.data;
    }

    private _errorMessage(data: unknown): string | undefined {
        if (data && typeof data === "object" && "message" in data) {
            return String((data as { message: unknown }).message);
        }
        return undefined;
    }
}

/**
 * Wrap a file stream as `multipart/form-data` (streamed, no buffering) for
 * the existing `/api/assets` upload endpoints: optional text fields first,
 * then the `file` part.
 */
export function multipartBody(
    file: Readable,
    filename: string,
    mimeType: string,
    fields?: Record<string, string>,
): { stream: Readable; contentType: string } {
    const boundary = `herpwebdav${Crypto.randomBytes(12).toString("hex")}`;

    async function* generate(): AsyncGenerator<Buffer> {
        for (const [name, value] of Object.entries(fields ?? {})) {
            yield Buffer.from(
                `--${boundary}\r\ncontent-disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
                "utf8",
            );
        }
        // Filename goes UTF-8 raw (browser behaviour, busboy reads it with
        // defParamCharset utf8) — only quotes/linebreaks must not survive.
        const safeFilename = filename.replace(/"/g, "%22").replace(/[\r\n]/g, " ");
        yield Buffer.from(
            `--${boundary}\r\n` +
            `content-disposition: form-data; name="file"; filename="${safeFilename}"\r\n` +
            `content-type: ${mimeType || "application/octet-stream"}\r\n\r\n`,
            "utf8",
        );
        for await (const chunk of file) {
            yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
        }
        yield Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
    }

    return {
        stream: Readable.from(generate()),
        contentType: `multipart/form-data; boundary=${boundary}`,
    };
}
