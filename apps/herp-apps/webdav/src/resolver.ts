import type { Readable } from "node:stream";
import { hasExpressions, resolve as resolveExpression } from "herp-expressions";
import { resolveContextValue, type ContextData } from "herp-context";
import HerpApi, { ApiError, type ApiRecord } from "./herpApi.js";
import KeyedMutex from "./mutex.js";
import TtlCache from "./ttlCache.js";
import { expandListNodes } from "./mountExpansion.js";
import type {
    IMountChild,
    IMountConfig,
    IPrincipalCredentials,
    IPutResult,
    IResolveResult,
    IWebdavEntry,
    IWebdavAppConfig,
} from "./types.js";
import {
    dedupeFilenames,
    dedupeNames,
    extensionOf,
    folderNameMatchesRecord,
    recordFolderName,
    replaceIndexToken,
    sanitizeSegment,
    shortId,
} from "./naming.js";

/**
 * @file The virtual filesystem of the WebDAV app: maps a DAV path onto the folder tree of the app
 * settings and the herp records below it. `configure` takes a new tree while the app runs.
 */

const DEFAULT_LIST_LIMIT = 200;

interface IContentAddress {
    bundle: string;
    entity: string;
}

/** Parse a content hid ("Content__his__order.68…") into its address parts. */
export function parseContentHid(hid: string): (IContentAddress & { hid: string }) | undefined {
    const match = /^Content__(.+?)__([^.]+)\.[a-f0-9]{24}$/.exec(hid);
    if (!match) return undefined;
    return { bundle: match[1], entity: match[2], hid };
}

/** Normalize a stored reference value (hid string | populated | list) to hids. */
export function referencedHids(value: unknown): Array<string> {
    const toHid = (item: unknown): string | undefined => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "_hid" in item) return String((item as { _hid: unknown })._hid);
        return undefined;
    };
    if (Array.isArray(value)) return value.map(toHid).filter((hid): hid is string => !!hid);
    const single = toHid(value);
    return single ? [single] : [];
}

interface INamedRecord {
    record: ApiRecord;
    address: IContentAddress;
    name: string;
}

/**
 * `tenant` is the AMBIENT tenant scope carried down every cursor: undefined
 * at the root (⇒ herp's default tenant), set to a tenant record's hid once a
 * `tenantScope` entity-list is crossed, then inherited by everything below
 * and sent as the `X-Tenant` header on every content/asset call. herp treats
 * tenant as a pure data partition and enforces access purely through the
 * user's (global) permissions, so this only changes WHICH data is scoped.
 */
type RootCursor = { kind: "root" };
/** A configured folder with NO db query behind it — pure structure. */
type StaticCursor = {
    kind: "static";
    children: Array<IMountChild>;
    /** listLimit inherited down to nested entity lists. */
    inheritedLimit?: number;
    name: string;
    tenant?: string;
};
/** A folder listing the records of one entity (+filter). */
type EntityListCursor = {
    kind: "entityList";
    address: IContentAddress;
    filter?: Record<string, unknown>;
    /** Order of the records; it decides which ones the cap keeps. */
    sort?: Record<string, 1 | -1>;
    recordLabel?: string;
    /** Effective cap of this listing (node > inherited > global). */
    listLimit: number;
    /** Per-record descent (asset / reference levels). */
    recordChildren: Array<IMountChild>;
    name: string;
    /**
     * The enclosing record when this entity list sits UNDER a record — its
     * fields are exposed to the filter as `{{context(parent:/path)}}`. This
     * is the reverse-listing lever: a customer folder listing the orders
     * that reference it (`order.customer == {{context(parent:/_hid)}}`),
     * mirroring a dashboard's context-scoped sub-view.
     */
    parentRecord?: ApiRecord;
    /** When true, descending a record of this list sets the tenant scope to
     *  that record's hid (a `tenants` root level). */
    tenantScope?: boolean;
    tenant?: string;
};
type RecordCursor = {
    kind: "record";
    address: IContentAddress;
    record: ApiRecord;
    children: Array<IMountChild>;
    name: string;
    /**
     * Set when this "record" is an EMBEDDED element of a
     * FieldMultiple(items: document|block) — `record` is the element,
     * writes must go through the host record's array field.
     */
    embedded?: { host: RecordCursor; fieldName: string; index: number };
    tenant?: string;
};
type AssetFolderCursor = {
    kind: "assetFolder";
    parent: RecordCursor;
    fieldName: string;
    assetTypeHid?: string;
    multiple: boolean;
    name: string;
    tenant?: string;
    /**
     * Set for a folder over an entry of a `dynamicDocumentValues` map
     * (`dynamicAssets` node): the asset hids live one level down, at
     * `record[valuesField][fieldName]` — reads and the field-link write go
     * through the map instead of a top-level field.
     */
    valuesField?: string;
};
type FileCursor = { kind: "file"; folder: AssetFolderCursor; asset: ApiRecord; name: string; tenant?: string };
type Cursor = RootCursor | StaticCursor | EntityListCursor | RecordCursor | AssetFolderCursor | FileCursor;

/** Which node kind a configured child describes (see IMountChild). */
function nodeKindOf(child: IMountChild): "asset" | "dynamicAssets" | "reference" | "items" | "entity" | "static" {
    if (child.asset) return "asset";
    if (child.dynamicAssets) return "dynamicAssets";
    if (child.reference) return "reference";
    if (child.items) return "items";
    if (child.entity) return "entity";
    return "static";
}

/**
 * The virtual filesystem: maps a WebDAV path (first segment = mount, mounts
 * declared in the app settings) onto the herp content graph, statelessly
 * per request through the generic content/asset endpoints — signed with the
 * end user's key, so herp's Provider layer enforces the user's permissions
 * on every hop. Records the user must not read simply do not appear.
 */
const USER_CACHE_TTL_MS = 60_000;
/** AssetTypes are yml config — they change rarely; cache the allowed
 *  extensions to pre-validate uploads without a request per PUT. */
const ASSET_TYPE_CACHE_TTL_MS = 300_000;
/** Default burst-cache window for entity-list queries. */
const DEFAULT_LIST_CACHE_TTL_MS = 1_500;

interface IListResult {
    records: Array<ApiRecord>;
    truncated: boolean;
}

export default class WebdavResolver {
    private readonly _api: HerpApi;
    private _mounts: Array<IMountConfig> = [];
    private _listLimit = DEFAULT_LIST_LIMIT;
    /** currentUser per api key — one info call per principal per minute. */
    private readonly _userCache = new Map<string, { user: ApiRecord; expiresAt: number }>();
    /** allowed extensions per AssetType hid (lowercase, no dot). */
    private readonly _assetTypeCache = new Map<string, { extensions: Array<string>; expiresAt: number }>();
    /** Serialises field-link writes per (record, field) — kills the
     *  concurrent-upload lost-update race. */
    private readonly _fieldMutex = new KeyedMutex();
    /** Coalesces the burst of identical entity-list queries a single folder
     *  browse produces; keyed per principal (results are permission-filtered). */
    private _listCache = new TtlCache<IListResult>(DEFAULT_LIST_CACHE_TTL_MS);
    /** Same burst semantics for the effective-schema lookups a `dynamicAssets`
     *  folder browse produces (one per PROPFIND + one per descent). */
    private _schemaCache = new TtlCache<Record<string, unknown>>(DEFAULT_LIST_CACHE_TTL_MS);

    constructor(api: HerpApi, config: IWebdavAppConfig) {
        this._api = api;
        this.configure(config);
    }

    /**
     * Take a configuration: the mounts, the list limit and the cache window. Called at start and
     * each time an admin saves the app settings. The burst caches start empty with the new window.
     */
    public configure(config: IWebdavAppConfig): void {
        this._listCache = new TtlCache<IListResult>(config.listCacheTtlMs ?? DEFAULT_LIST_CACHE_TTL_MS);
        this._schemaCache = new TtlCache<Record<string, unknown>>(config.listCacheTtlMs ?? DEFAULT_LIST_CACHE_TTL_MS);
        // A mount either lists an entity directly (flat form) or is a
        // static folder over children — `name` is required either way.
        // Loop nodes (`list`) are expanded into plain nodes once, here.
        this._mounts = (config.mounts ?? [])
            .filter((mount) => !!mount.name && (!!mount.entity || (mount.children ?? []).length > 0))
            .map((mount) => (mount.children ? { ...mount, children: expandListNodes(mount.children) } : mount));
        this._listLimit = config.listLimit ?? DEFAULT_LIST_LIMIT;
    }

    // ── Public surface (used by the DAV verb handlers) ───────────────────

    /** Resolve a path ("" = root). depth 1 additionally lists children. */
    public async resolve(credentials: IPrincipalCredentials, path: string, depth: 0 | 1): Promise<IResolveResult> {
        const segments = this._segments(path);
        if (segments.length === 0) {
            // The root itself needs no data — but the mount dialog of every
            // OS runs its first PROPFIND here, and wrong credentials must
            // fail THERE, not on the first folder open.
            await this._validateCredentials(credentials);
        }
        const cursor = await this._walk(credentials, segments);
        const node = this._entryOf(cursor);
        if (depth === 0 || !node.collection) {
            return { node };
        }
        const children = await this._childrenOf(credentials, cursor);
        return { node, children: children.entries, truncated: children.truncated || undefined };
    }

    /** True when `path` is an asset folder (files live directly here). Used to
     *  gate MKCOL: a client's atomic-save staging dir is only allowed where its
     *  files would map back to real assets. */
    public async isAssetFolder(credentials: IPrincipalCredentials, path: string): Promise<boolean> {
        try {
            const cursor = await this._walk(credentials, this._segments(path));
            return cursor.kind === "assetFolder";
        } catch {
            return false;
        }
    }

    /**
     * `PUT` a file: an existing name replaces the Asset bytes (a Version),
     * a new name creates an Asset and links it into the folder's field.
     */
    public async putFile(credentials: IPrincipalCredentials, path: string, mimeType: string, data: Readable): Promise<IPutResult> {
        const segments = this._segments(path);
        const filename = segments[segments.length - 1];
        if (!filename) throw new ApiError(403, "PUT requires a file path");

        const folder = await this._requireAssetFolder(credentials, segments.slice(0, -1));
        const files = await this._assetsOf(credentials, folder);
        const existing = files.find((file) => file.name === filename);

        if (existing) {
            const updated = await this._api.replaceAssetBytes(
                credentials,
                String(existing.asset._hid),
                filename,
                mimeType,
                data,
                folder.tenant,
            );
            const blob = updated.blob as { checksum?: string; size?: number } | undefined;
            return { created: false, assetHid: String(updated._hid), etag: blob?.checksum, size: blob?.size };
        }

        if (!folder.multiple && files.length > 0) {
            throw new ApiError(403, `"${folder.name}" holds a single file — replace "${files[0].name}" instead`);
        }
        if (!folder.assetTypeHid) {
            throw new ApiError(403, `Mount config of "${folder.name}" is missing assetType — uploads are disabled`);
        }

        // Reject a forbidden extension BEFORE streaming the whole file up:
        // saves a pointless large upload and yields a clear, logged reason
        // (DAV clients only surface an opaque OS error otherwise).
        await this._ensureExtensionAllowed(credentials, folder.assetTypeHid, filename);

        const created = await this._api.uploadAsset(credentials, folder.assetTypeHid, filename, mimeType, data, folder.tenant);

        // The create response is permission-FILTERED: without content read
        // on system assets it comes back without _hid — linking would write
        // the string "undefined" into the field. Fail loud instead.
        const createdHid = created._hid ? String(created._hid) : "";
        if (!createdHid) {
            throw new ApiError(
                403,
                "Asset was created but its id is not readable — the user lacks content read permission on system assets",
            );
        }

        try {
            await this._writeFieldLink(credentials, folder, (current) => {
                if (!folder.multiple && current.length > 0) {
                    // The folder LOOKED empty (a linked asset can be hidden by
                    // a read permission/glitch) but the freshly-read field is
                    // not — never silently orphan the existing link.
                    throw new ApiError(409, `"${folder.name}" already holds a file that is currently not readable — refresh or remove it first`);
                }
                return folder.multiple ? [...current, createdHid] : createdHid;
            });
        } catch (error) {
            // The asset would be orphaned without its field link — undo.
            await this._api.deleteAsset(credentials, createdHid, folder.tenant).catch(() => undefined);
            throw error;
        }

        const blob = created.blob as { checksum?: string; size?: number } | undefined;
        return { created: true, assetHid: createdHid, etag: blob?.checksum, size: blob?.size };
    }

    /** `DELETE` a file: unlink from the field, then delete the Asset. */
    public async deleteFile(credentials: IPrincipalCredentials, path: string): Promise<void> {
        const cursor = await this._walk(credentials, this._segments(path));
        if (cursor.kind !== "file") {
            throw new ApiError(403, "Only files can be deleted — folders are defined by the mount configuration");
        }

        const assetHid = String(cursor.asset._hid);
        await this._writeFieldLink(credentials, cursor.folder, (current) => {
            const remaining = current.filter((hid) => hid !== assetHid);
            return cursor.folder.multiple ? remaining : null;
        });
        await this._api.deleteAsset(credentials, assetHid, cursor.folder.tenant);
    }

    /**
     * `MOVE` = rename within the same folder (v1 scope). The new name must
     * pass the AssetType's extension gate — a rename must not smuggle a
     * forbidden extension past the upload validation.
     */
    public async rename(credentials: IPrincipalCredentials, fromPath: string, toPath: string): Promise<IWebdavEntry> {
        const fromSegments = this._segments(fromPath);
        const toSegments = this._segments(toPath);
        const newName = toSegments[toSegments.length - 1];

        if (
            !newName ||
            fromSegments.length !== toSegments.length ||
            fromSegments.slice(0, -1).join("/") !== toSegments.slice(0, -1).join("/")
        ) {
            throw new ApiError(409, "MOVE is limited to renaming a file within its folder");
        }

        const cursor = await this._walk(credentials, fromSegments);
        if (cursor.kind !== "file") {
            throw new ApiError(403, "Only files can be renamed");
        }

        const siblings = await this._assetsOf(credentials, cursor.folder);
        if (siblings.some((file) => file.name === newName && String(file.asset._hid) !== String(cursor.asset._hid))) {
            throw new ApiError(409, `"${newName}" already exists in "${cursor.folder.name}"`);
        }

        await this._checkExtensionAllowed(credentials, cursor.asset, newName);

        const updated = await this._api.updateContent(credentials, "system", "assets", String(cursor.asset._hid), {
            filename: newName,
        }, cursor.folder.tenant);
        return this._fileEntry({ kind: "file", folder: cursor.folder, asset: updated, name: newName, tenant: cursor.folder.tenant });
    }

    // ── Path walking ─────────────────────────────────────────────────────

    private _segments(path: string): Array<string> {
        return path.split("/").filter((segment) => segment.length > 0);
    }

    /** Probe the api with the caller's key; only a 401 bubbles up (a 403
     *  merely means the probe entity is not readable for this user). */
    private async _validateCredentials(credentials: IPrincipalCredentials): Promise<void> {
        const probe = this._firstEntityNode(this._mounts);
        if (!probe) return;
        const address = this._addressOf(probe);
        try {
            // No filter: the probe only asserts the key is valid, and the
            // configured filter may contain currentUser expressions.
            await this._api.listContent(credentials, address.bundle, address.entity, { limit: 1 });
        } catch (error) {
            if (error instanceof ApiError && error.status === 401) throw error;
        }
    }

    /** Depth-first search of the first entity node in the config tree. */
    private _firstEntityNode(nodes: Array<IMountChild>): IMountChild | undefined {
        for (const node of nodes) {
            const kind = nodeKindOf(node);
            if (kind === "entity") return node;
            if (kind === "static") {
                const nested = this._firstEntityNode(node.children ?? []);
                if (nested) return nested;
            }
        }
        return undefined;
    }

    private async _walk(credentials: IPrincipalCredentials, segments: Array<string>): Promise<Cursor> {
        let cursor: Cursor = { kind: "root" };
        for (const segment of segments) {
            const next = await this._descend(credentials, cursor, segment);
            if (!next) {
                throw new ApiError(404, `WebDAV path segment "${segment}" not found`);
            }
            cursor = next;
        }
        return cursor;
    }

    private async _descend(credentials: IPrincipalCredentials, cursor: Cursor, segment: string): Promise<Cursor | undefined> {
        switch (cursor.kind) {
            case "root": {
                const mount = this._mounts.find((candidate) => this._mountSegment(candidate) === segment || candidate.name === segment);
                return mount ? this._cursorFromNode(mount, this._mountSegment(mount), undefined, undefined, undefined) : undefined;
            }
            case "static": {
                for (const child of cursor.children) {
                    const kind = nodeKindOf(child);
                    if (kind !== "static" && kind !== "entity") continue;
                    const name = this._staticSegment(child);
                    if (!name) continue;
                    if (name === segment || child.name === segment) {
                        return this._cursorFromNode(child, name, cursor.inheritedLimit, undefined, cursor.tenant);
                    }
                }
                return undefined;
            }
            case "entityList": {
                const { records } = await this._listRecords(credentials, cursor);
                return this._matchRecord(cursor, records, segment);
            }
            case "record": {
                for (const child of cursor.children) {
                    if (nodeKindOf(child) === "static") {
                        // A static grouping folder under a record (e.g. the
                        // static children of a tenant folder). It is not
                        // record-relative — it just carries the ambient tenant
                        // down to its own entity/static children.
                        const name = this._staticSegment(child);
                        if (name && (name === segment || child.name === segment)) {
                            return this._cursorFromNode(child, name, undefined, undefined, cursor.tenant);
                        }
                        continue;
                    }
                    if (child.asset) {
                        const folder = this._assetFolderCursor(cursor, child);
                        if (folder.name === segment) return folder;
                        continue;
                    }
                    if (child.dynamicAssets) {
                        const folders = await this._dynamicAssetFolders(credentials, cursor, child);
                        const match = folders.find((folder) => folder.name === segment);
                        if (match) return match;
                        continue;
                    }
                    if (child.items) {
                        const match = this._embeddedItems(cursor, child).find(
                            (item) => item.name === segment || folderNameMatchesRecord(segment, item.stableId ?? "", item.name),
                        );
                        if (match) return match.cursor;
                        continue;
                    }
                    if (child.entity) {
                        // Reverse listing: a fresh entity query scoped by the
                        // enclosing record via `{{context(parent:/…)}}`.
                        const name = this._staticSegment(child);
                        if (name && (name === segment || child.name === segment)) {
                            return this._cursorFromNode(child, name, undefined, cursor.record, cursor.tenant);
                        }
                        continue;
                    }
                    if (child.reference) {
                        const referenced = await this._referencedRecords(credentials, cursor, child);
                        for (const named of referenced) {
                            if (folderNameMatchesRecord(segment, String(named.record._hid ?? ""), named.name)) {
                                return { kind: "record", address: named.address, record: named.record, children: child.children ?? [], name: named.name, tenant: cursor.tenant };
                            }
                        }
                    }
                }
                return undefined;
            }
            case "assetFolder": {
                const files = await this._assetsOf(credentials, cursor);
                const file = files.find((candidate) => candidate.name === segment);
                return file ? { kind: "file", folder: cursor, asset: file.asset, name: file.name, tenant: cursor.tenant } : undefined;
            }
            case "file":
                return undefined;
        }
    }

    private async _childrenOf(credentials: IPrincipalCredentials, cursor: Cursor): Promise<{ entries: Array<IWebdavEntry>; truncated: boolean }> {
        switch (cursor.kind) {
            case "root": {
                return { entries: this._mounts.map((mount) => ({ name: this._mountSegment(mount), collection: true })), truncated: false };
            }
            case "static": {
                const entries: Array<IWebdavEntry> = [];
                for (const child of cursor.children) {
                    const kind = nodeKindOf(child);
                    if (kind !== "static" && kind !== "entity") continue;
                    const name = this._staticSegment(child);
                    if (name) entries.push({ name, collection: true });
                }
                return { entries, truncated: false };
            }
            case "entityList": {
                const { records, truncated } = await this._listRecords(credentials, cursor);
                const entries = this._namedRecordList(records, cursor.recordLabel, cursor.address.entity).map(({ record, name }) =>
                    this._folderEntry(name, record),
                );
                return { entries, truncated };
            }
            case "record": {
                const entries: Array<IWebdavEntry> = [];
                for (const child of cursor.children) {
                    if (nodeKindOf(child) === "static") {
                        // Static grouping folder under a record (e.g. a tenant
                        // folder's static children) — list it by name.
                        const name = this._staticSegment(child);
                        if (name) entries.push({ name, collection: true });
                        continue;
                    }
                    if (child.asset) {
                        entries.push(this._folderEntry(this._assetFolderCursor(cursor, child).name, cursor.record));
                        continue;
                    }
                    if (child.dynamicAssets) {
                        for (const folder of await this._dynamicAssetFolders(credentials, cursor, child)) {
                            entries.push(this._folderEntry(folder.name, cursor.record));
                        }
                        continue;
                    }
                    if (child.items) {
                        for (const item of this._embeddedItems(cursor, child)) {
                            entries.push(this._folderEntry(item.name, cursor.record));
                        }
                        continue;
                    }
                    if (child.entity) {
                        // Reverse-listing folder — the query runs on descent.
                        const name = this._staticSegment(child);
                        if (name) entries.push(this._folderEntry(name, cursor.record));
                        continue;
                    }
                    if (child.reference) {
                        const referenced = await this._referencedRecords(credentials, cursor, child);
                        for (const named of referenced) {
                            entries.push(this._folderEntry(named.name, named.record));
                        }
                    }
                }
                return { entries, truncated: false };
            }
            case "assetFolder": {
                const files = await this._assetsOf(credentials, cursor);
                return {
                    entries: files.map((file) => this._fileEntry({ kind: "file", folder: cursor, asset: file.asset, name: file.name })),
                    truncated: false,
                };
            }
            case "file":
                return { entries: [], truncated: false };
        }
    }

    // ── Node / record level ──────────────────────────────────────────────

    /** The mount's folder name: its label unless another mount shares it. */
    private _mountSegment(mount: IMountConfig): string {
        const label = sanitizeSegment(mount.label ?? "") || mount.name;
        const collides = this._mounts.some(
            (other) => other.name !== mount.name && (sanitizeSegment(other.label ?? "") || other.name) === label,
        );
        return collides ? mount.name : label;
    }

    /** Folder name of a static/entity node ("" ⇒ invalid, skipped). */
    private _staticSegment(child: IMountChild): string {
        return sanitizeSegment(child.label ?? child.name ?? "") || (child.name ?? "");
    }

    /** Cursor for a configured static or entity node. `parentRecord` is set
     *  when the node sits under a record (reverse listing); `tenant` is the
     *  ambient tenant scope inherited from above. */
    private _cursorFromNode(
        node: IMountChild,
        name: string,
        inheritedLimit: number | undefined,
        parentRecord: ApiRecord | undefined,
        tenant: string | undefined,
    ): StaticCursor | EntityListCursor {
        if (nodeKindOf(node) === "entity") {
            return {
                kind: "entityList",
                address: this._addressOf(node),
                filter: node.filter,
                sort: node.sort,
                recordLabel: node.recordLabel,
                listLimit: node.listLimit ?? inheritedLimit ?? this._listLimit,
                recordChildren: node.children ?? [],
                name,
                parentRecord,
                tenantScope: node.tenantScope === true,
                tenant,
            };
        }
        return {
            kind: "static",
            children: node.children ?? [],
            inheritedLimit: node.listLimit ?? inheritedLimit,
            name,
            tenant,
        };
    }

    private _addressOf(node: IMountChild): IContentAddress {
        const entity = node.entity;
        if (!entity) {
            throw new ApiError(500, `Node "${node.name ?? node.label ?? "?"}" has no entity`);
        }
        if (typeof entity === "object") return { bundle: entity.bundle, entity: entity.entity };
        const separator = entity.includes("__") ? "__" : ".";
        const index = entity.indexOf(separator);
        if (index <= 0) {
            throw new ApiError(500, `Node "${node.name ?? "?"}": entity must be "<bundle>__<entity>"`);
        }
        return { bundle: entity.slice(0, index), entity: entity.slice(index + separator.length) };
    }

    private async _listRecords(credentials: IPrincipalCredentials, cursor: EntityListCursor): Promise<IListResult> {
        const filter = await this._resolveFilter(credentials, cursor.filter, cursor.parentRecord);
        // Key per principal — the api returns permission-filtered results, so
        // one user's listing must never be served to another. Includes the
        // fully RESOLVED filter, so a customer's reverse listing keys on that
        // customer's hid (ACME ≠ Globex), and the sort, which decides what the cap keeps.
        const key = `${credentials.keyId} ${cursor.tenant ?? ""} ${cursor.address.bundle}/${cursor.address.entity} ${cursor.listLimit} ${JSON.stringify(filter ?? null)} ${JSON.stringify(cursor.sort ?? null)}`;
        return this._listCache.get(key, async () => {
            const result = await this._api.listContent(credentials, cursor.address.bundle, cursor.address.entity, {
                filter,
                sort: cursor.sort,
                limit: cursor.listLimit,
                tenant: cursor.tenant,
            });
            return { records: result.data, truncated: result.length > result.data.length };
        });
    }

    /**
     * Resolve context expressions inside a filter before querying:
     *  - `{{context(currentUser:/path)}}` → the calling user (per-user mounts
     *    like `createdBy: { $eq: "{{context(currentUser:/_hid)}}" }`).
     *  - `{{context(parent:/path)}}` → the enclosing record, for reverse
     *    listings (`order.customer == {{context(parent:/_hid)}}` under a
     *    customer folder).
     * The user is fetched once per principal (60s cache) and ONLY when the
     * filter references it; `parent` needs no fetch (already in hand).
     */
    private async _resolveFilter(
        credentials: IPrincipalCredentials,
        filter: Record<string, unknown> | undefined,
        parentRecord?: ApiRecord,
    ): Promise<Record<string, unknown> | undefined> {
        if (!filter) return filter;
        const serialized = JSON.stringify(filter);
        if (!serialized.includes("{{")) return filter;

        const contextData: Record<string, { values: ApiRecord }> = {};
        if (serialized.includes("currentUser")) {
            contextData.currentUser = { values: await this._currentUser(credentials) };
        }
        if (parentRecord) {
            contextData.parent = { values: parentRecord };
        }
        const data = contextData as unknown as ContextData;
        const resolvePath = (contextKey: string, path: string): unknown => resolveContextValue(data, contextKey, path);

        const resolveValue = (value: unknown): unknown => {
            if (typeof value === "string") {
                // A single expression keeps its raw type (string/array/…)
                // so `$eq`/`$in` receive properly typed operands.
                return hasExpressions(value) ? resolveExpression(value, { resolvePath }) : value;
            }
            if (Array.isArray(value)) return value.map(resolveValue);
            if (value && typeof value === "object") {
                const resolved: Record<string, unknown> = {};
                for (const [key, entry] of Object.entries(value)) {
                    resolved[key] = resolveValue(entry);
                }
                return resolved;
            }
            return value;
        };

        return resolveValue(filter) as Record<string, unknown>;
    }

    private async _currentUser(credentials: IPrincipalCredentials): Promise<ApiRecord> {
        const cached = this._userCache.get(credentials.keyId);
        if (cached && cached.expiresAt > Date.now()) return cached.user;

        const user = await this._api.getUserInfo(credentials);
        this._userCache.set(credentials.keyId, { user, expiresAt: Date.now() + USER_CACHE_TTL_MS });
        return user;
    }

    /**
     * Names of one record listing: plain resolved labels, collisions get
     * the short-id suffix (all colliding entries — see dedupeNames).
     */
    private _namedRecordList(
        records: Array<ApiRecord>,
        labelTemplate: string | undefined,
        fallback: string,
    ): Array<{ record: ApiRecord; name: string }> {
        const names = dedupeNames(
            records.map((record, index) => ({
                key: index,
                base: recordFolderName(this._resolveLabel(labelTemplate, record, index), fallback),
                suffix: shortId(String(record._hid ?? "")),
            })),
        );
        return records.map((record, index) => ({ record, name: names.get(index) as string }));
    }

    /** The tenant a record cursor carries: a `tenantScope` list makes each
     *  record set the scope to its own hid; otherwise the ambient tenant. */
    private _recordTenant(list: EntityListCursor, record: ApiRecord): string | undefined {
        return list.tenantScope ? String(record._hid ?? "") || undefined : list.tenant;
    }

    private _matchRecord(list: EntityListCursor, records: Array<ApiRecord>, segment: string): RecordCursor | undefined {
        for (const { record, name } of this._namedRecordList(records, list.recordLabel, list.address.entity)) {
            if (folderNameMatchesRecord(segment, String(record._hid ?? ""), name)) {
                return {
                    kind: "record",
                    address: list.address,
                    record,
                    children: list.recordChildren,
                    name,
                    tenant: this._recordTenant(list, record),
                };
            }
        }
        return undefined;
    }

    /** Referenced records of one `reference:` level, resolved + named.
     *  Records the principal must not read are silently hidden. */
    private async _referencedRecords(
        credentials: IPrincipalCredentials,
        parent: RecordCursor,
        child: IMountChild,
    ): Promise<Array<INamedRecord>> {
        const hids = referencedHids(parent.record[child.reference as string]);
        const loaded: Array<{ record: ApiRecord; address: IContentAddress; label: string; hid: string }> = [];

        for (const [index, hid] of hids.entries()) {
            const parsed = parseContentHid(hid);
            if (!parsed) continue;
            try {
                const record = await this._api.getContent(credentials, parsed.bundle, parsed.entity, hid, parent.tenant);
                loaded.push({
                    record,
                    address: { bundle: parsed.bundle, entity: parsed.entity },
                    label: this._resolveLabel(child.label, record, index),
                    hid,
                });
            } catch (error) {
                if (!(error instanceof ApiError) || error.status >= 500) throw error;
            }
        }

        const names = dedupeNames(
            loaded.map((entry, index) => ({
                key: index,
                base: recordFolderName(entry.label, entry.address.entity),
                suffix: shortId(entry.hid),
            })),
        );
        return loaded.map((entry, index) => ({ record: entry.record, address: entry.address, name: names.get(index) as string }));
    }

    /**
     * The embedded elements of a `FieldMultiple(items: document|block)`
     * field as record-like folders. Elements have no own hid — names use
     * the label template (default: the 1-based position); when an element
     * carries an own `_hid`/`id` it gets the stable short-id suffix like
     * real records, otherwise colliding names fall back to a position
     * suffix.
     */
    private _embeddedItems(
        parent: RecordCursor,
        child: IMountChild,
    ): Array<{ cursor: RecordCursor; name: string; stableId?: string }> {
        const fieldName = child.items as string;
        const raw = parent.record[fieldName];
        const elements = Array.isArray(raw)
            ? raw.filter((element): element is ApiRecord => !!element && typeof element === "object")
            : [];

        const stableIds = elements.map((element) =>
            element._hid ? String(element._hid) : element.id ? String(element.id) : undefined,
        );
        const names = dedupeNames(
            elements.map((element, index) => ({
                key: index,
                base: recordFolderName(this._resolveLabel(child.label, element, index), String(index + 1)),
                suffix: stableIds[index] ? shortId(stableIds[index] as string) : String(index + 1),
            })),
        );

        return elements.map((element, index) => {
            const name = names.get(index) as string;
            return {
                name,
                stableId: stableIds[index],
                cursor: {
                    kind: "record",
                    address: parent.address,
                    record: element,
                    children: child.children ?? [],
                    name,
                    embedded: { host: parent, fieldName, index },
                    tenant: parent.tenant,
                },
            };
        });
    }

    private _resolveLabel(template: string | undefined, record: ApiRecord, index: number): string {
        if (!template) return "";
        const withIndex = replaceIndexToken(template, index);
        if (!hasExpressions(withIndex)) return withIndex;

        const data = { record: { values: record } } as unknown as ContextData;
        const resolved = resolveExpression(withIndex, {
            resolvePath: (contextKey: string, path: string): unknown => resolveContextValue(data, contextKey, path),
        });
        return typeof resolved === "string" ? resolved : String(resolved ?? "");
    }

    // ── Asset-folder level ───────────────────────────────────────────────

    /**
     * Asset folders of a `dynamicAssets` node: the record's EFFECTIVE runtime
     * schema (fetched from the referenced record — inheritance composed by
     * the API) yields one folder per asset entry. A `fieldType: asset` entry
     * holds one file, a `multiple` of asset items holds many; the AssetType
     * gate comes straight from the entry definition. No reference set yet —
     * or a source the principal must not read — simply shows no folders.
     */
    private async _dynamicAssetFolders(
        credentials: IPrincipalCredentials,
        parent: RecordCursor,
        child: IMountChild,
    ): Promise<Array<AssetFolderCursor>> {
        const valuesField = child.dynamicAssets as string;
        const source = child.schemaSource;
        if (!source?.referenceField || !source.schemaField) {
            throw new ApiError(500, `Node "${child.label ?? valuesField}": dynamicAssets needs schemaSource { referenceField, schemaField }`);
        }

        const sourceHid = referencedHids(parent.record[source.referenceField])[0];
        const parsed = sourceHid ? parseContentHid(sourceHid) : undefined;
        if (!parsed) return [];

        let schema: Record<string, unknown>;
        const key = `${credentials.keyId} ${parent.tenant ?? ""} schema ${parsed.hid}/${source.schemaField}`;
        try {
            schema = await this._schemaCache.get(key, () =>
                this._api.getEffectiveSchema(credentials, parsed.bundle, parsed.entity, parsed.hid, source.schemaField, parent.tenant),
            );
        } catch (error) {
            if (!(error instanceof ApiError) || error.status >= 500) throw error;
            return [];
        }

        const assetEntries: Array<{ key: string; label: string; assetTypeHid?: string; multiple: boolean }> = [];
        for (const [entryKey, definition] of Object.entries(schema)) {
            if (!definition || typeof definition !== "object") continue;
            const entry = definition as Record<string, unknown>;
            if (entry.fieldType === "asset") {
                assetEntries.push({
                    key: entryKey,
                    label: String(entry.label ?? entryKey),
                    assetTypeHid: referencedHids(entry.assetType)[0],
                    multiple: false,
                });
                continue;
            }
            if (entry.fieldType === "multiple") {
                const items = entry.items;
                if (items && typeof items === "object" && (items as Record<string, unknown>).fieldType === "asset") {
                    assetEntries.push({
                        key: entryKey,
                        label: String(entry.label ?? entryKey),
                        assetTypeHid: referencedHids((items as Record<string, unknown>).assetType)[0],
                        multiple: true,
                    });
                }
            }
        }

        const names = dedupeNames(
            assetEntries.map((entry, index) => ({
                key: index,
                base: sanitizeSegment(entry.label) || entry.key,
                suffix: entry.key,
            })),
        );
        return assetEntries.map((entry, index) => ({
            kind: "assetFolder",
            parent,
            fieldName: entry.key,
            valuesField,
            assetTypeHid: entry.assetTypeHid,
            multiple: entry.multiple,
            name: names.get(index) as string,
            tenant: parent.tenant,
        }));
    }

    /** Raw value behind an asset folder — a top-level field, or one level
     *  inside the dynamic values map (`dynamicAssets`). */
    private _assetFieldValue(record: ApiRecord, folder: AssetFolderCursor): unknown {
        if (!folder.valuesField) return record[folder.fieldName];
        const map = record[folder.valuesField];
        return map && typeof map === "object" && !Array.isArray(map)
            ? (map as Record<string, unknown>)[folder.fieldName]
            : undefined;
    }

    private _assetFolderCursor(parent: RecordCursor, child: IMountChild): AssetFolderCursor {
        const fieldName = child.asset as string;
        return {
            kind: "assetFolder",
            parent,
            fieldName,
            assetTypeHid: child.assetType,
            multiple: child.multiple !== false,
            name: sanitizeSegment(child.label ?? fieldName) || fieldName,
            tenant: parent.tenant,
        };
    }

    private async _requireAssetFolder(credentials: IPrincipalCredentials, segments: Array<string>): Promise<AssetFolderCursor> {
        const cursor = await this._walk(credentials, segments);
        if (cursor.kind !== "assetFolder") {
            throw new ApiError(409, "Files can only be written into asset folders — this level is defined by the mount configuration");
        }
        return cursor;
    }

    /** The folder's Assets with their de-duplicated display names.
     *  Assets the principal must not read are silently hidden. */
    private async _assetsOf(credentials: IPrincipalCredentials, folder: AssetFolderCursor): Promise<Array<{ asset: ApiRecord; name: string }>> {
        const hids = referencedHids(this._assetFieldValue(folder.parent.record, folder));
        const assets: Array<ApiRecord> = [];
        for (const hid of hids) {
            try {
                assets.push(await this._api.getAsset(credentials, hid, folder.tenant));
            } catch (error) {
                if (!(error instanceof ApiError) || error.status >= 500) throw error;
            }
        }
        const names = dedupeFilenames(assets.map((asset) => ({ hid: String(asset._hid), filename: String(asset.filename ?? "") })));
        return assets.map((asset) => ({ asset, name: names.get(String(asset._hid)) ?? String(asset.filename ?? "") }));
    }

    /**
     * Read-fresh + write the folder's field link. The parent record held by
     * the cursor may be stale by the time we write — re-read right before.
     * For embedded elements the asset field lives INSIDE the host record's
     * array field, so the whole array is rewritten on the host.
     *
     * Serialised per (record, top-level field): concurrent uploads into the
     * same asset field (Finder dropping several files at once) would each
     * read the old array and the last write would clobber the others' links
     * (lost update). The mutex makes each read see the previous write.
     */
    private async _writeFieldLink(
        credentials: IPrincipalCredentials,
        folder: AssetFolderCursor,
        update: (current: Array<string>) => Array<string> | string | null,
    ): Promise<void> {
        const parent = folder.parent;

        if (folder.valuesField) {
            if (parent.embedded) {
                throw new ApiError(403, "Writing dynamic asset fields below embedded items is not supported");
            }
            const { address } = parent;
            const recordHid = String(parent.record._hid);
            const valuesField = folder.valuesField;

            // The whole values map is rewritten — serialise on the MAP field,
            // so concurrent uploads into different attributes don't clobber.
            // A cleared single-asset entry stays as an explicit `null` (not a
            // missing key): update semantics keep the before value for keys
            // the payload omits, so only a null actually unlinks.
            await this._fieldMutex.runExclusive(`${recordHid}:${valuesField}`, async () => {
                const fresh = await this._api.getContent(credentials, address.bundle, address.entity, recordHid, folder.tenant);
                const raw = fresh[valuesField];
                const map = raw && typeof raw === "object" && !Array.isArray(raw)
                    ? { ...(raw as Record<string, unknown>) }
                    : {};
                map[folder.fieldName] = update(referencedHids(map[folder.fieldName]));
                await this._api.updateContent(credentials, address.bundle, address.entity, recordHid, {
                    [valuesField]: map,
                }, folder.tenant);
            });
            return;
        }

        if (parent.embedded) {
            if (parent.embedded.host.embedded) {
                throw new ApiError(403, "Writing below doubly-nested embedded items is not supported");
            }
            const host = parent.embedded.host;
            const recordHid = String(host.record._hid);
            const arrayField = parent.embedded.fieldName;

            // The whole host array is rewritten — serialise on the array
            // field, so writes into different elements of it don't clobber.
            await this._fieldMutex.runExclusive(`${recordHid}:${arrayField}`, async () => {
                const fresh = await this._api.getContent(credentials, host.address.bundle, host.address.entity, recordHid, folder.tenant);
                const rawArray = fresh[arrayField];
                const array = Array.isArray(rawArray) ? [...(rawArray as Array<unknown>)] : [];

                const index = this._embeddedIndexOf(array, parent);
                if (index === undefined) {
                    throw new ApiError(409, "The embedded element changed concurrently — reload and retry");
                }
                const element = { ...(array[index] as ApiRecord) };
                element[folder.fieldName] = update(referencedHids(element[folder.fieldName]));
                array[index] = element;

                await this._api.updateContent(credentials, host.address.bundle, host.address.entity, recordHid, {
                    [arrayField]: array,
                }, folder.tenant);
            });
            return;
        }

        const { address } = parent;
        const recordHid = String(parent.record._hid);
        await this._fieldMutex.runExclusive(`${recordHid}:${folder.fieldName}`, async () => {
            const fresh = await this._api.getContent(credentials, address.bundle, address.entity, recordHid, folder.tenant);
            const current = referencedHids(fresh[folder.fieldName]);
            await this._api.updateContent(credentials, address.bundle, address.entity, recordHid, {
                [folder.fieldName]: update(current),
            }, folder.tenant);
        });
    }

    /** Locate the embedded element in the freshly-read host array — by its
     *  own id when it has one, else by the position seen during the walk. */
    private _embeddedIndexOf(array: Array<unknown>, cursor: RecordCursor): number | undefined {
        const stableId = cursor.record._hid ?? cursor.record.id;
        if (stableId !== undefined) {
            const byId = array.findIndex(
                (element) =>
                    !!element &&
                    typeof element === "object" &&
                    String((element as ApiRecord)._hid ?? (element as ApiRecord).id ?? "") === String(stableId),
            );
            if (byId >= 0) return byId;
        }
        const index = (cursor.embedded as { index: number }).index;
        return index < array.length ? index : undefined;
    }

    /**
     * Allowed extensions of an AssetType (lowercase, no dot), cached — or
     * `undefined` when the type is not readable (user lacks assetType:read;
     * the API upload gate then stays the sole enforcement) or has no list.
     */
    private async _allowedExtensions(credentials: IPrincipalCredentials, assetTypeHid: string): Promise<Array<string> | undefined> {
        if (!assetTypeHid) return undefined;
        const cached = this._assetTypeCache.get(assetTypeHid);
        if (cached && cached.expiresAt > Date.now()) return cached.extensions;

        let extensions: Array<string>;
        try {
            const assetType = await this._api.getAssetType(credentials, assetTypeHid);
            const allowed = assetType.allowed as { extensions?: Array<string> } | undefined;
            extensions = (allowed?.extensions ?? []).map((extension) => extension.toLowerCase());
        } catch (error) {
            if (!(error instanceof ApiError) || error.status >= 500) throw error;
            return undefined;
        }
        this._assetTypeCache.set(assetTypeHid, { extensions, expiresAt: Date.now() + ASSET_TYPE_CACHE_TTL_MS });
        return extensions;
    }

    /** Fail fast (before uploading) when a filename's extension is rejected. */
    private async _ensureExtensionAllowed(credentials: IPrincipalCredentials, assetTypeHid: string, filename: string): Promise<void> {
        const extensions = await this._allowedExtensions(credentials, assetTypeHid);
        if (!extensions || extensions.length === 0) return;
        const ext = extensionOf(filename);
        if (!extensions.includes(ext)) {
            throw new ApiError(
                403,
                ext
                    ? `".${ext}" is not allowed here — this folder accepts: ${extensions.join(", ")}`
                    : `"${filename}" has no extension — this folder accepts: ${extensions.join(", ")}`,
            );
        }
    }

    /** Rename gate: the target extension must be allowed by the AssetType. */
    private async _checkExtensionAllowed(credentials: IPrincipalCredentials, asset: ApiRecord, newName: string): Promise<void> {
        await this._ensureExtensionAllowed(credentials, String(asset.assetType ?? ""), newName);
    }

    // ── Entry shaping ────────────────────────────────────────────────────

    private _recordEntry(cursor: RecordCursor): IWebdavEntry {
        return this._folderEntry(cursor.name, cursor.record);
    }

    private _folderEntry(name: string, record?: ApiRecord): IWebdavEntry {
        return {
            name,
            collection: true,
            mtime: record?.updatedAt ? String(record.updatedAt) : undefined,
            ctime: record?.createdAt ? String(record.createdAt) : undefined,
        };
    }

    private _fileEntry(cursor: FileCursor): IWebdavEntry {
        const blob = cursor.asset.blob as { size?: number; mimeType?: string; checksum?: string } | undefined;
        return {
            name: cursor.name,
            collection: false,
            size: blob?.size,
            mimeType: blob?.mimeType,
            etag: blob?.checksum,
            mtime: cursor.asset.updatedAt ? String(cursor.asset.updatedAt) : undefined,
            ctime: cursor.asset.createdAt ? String(cursor.asset.createdAt) : undefined,
            assetHid: String(cursor.asset._hid),
            tenant: cursor.tenant,
        };
    }

    private _entryOf(cursor: Cursor): IWebdavEntry {
        switch (cursor.kind) {
            case "root":
                return { name: "", collection: true };
            case "static":
            case "entityList":
                return { name: cursor.name, collection: true };
            case "record":
                return this._recordEntry(cursor);
            case "assetFolder":
                return this._folderEntry(cursor.name, cursor.parent.record);
            case "file":
                return this._fileEntry(cursor);
        }
    }
}
