import type { Severity } from "./notifyCases.js";

/**
 * @file Configuration and wire types of the WebDAV app. Everything lives in the app — the herp API
 * stays untouched: the app resolves its mount trees against the EXISTING generic content/asset
 * endpoints, signed per request with the end user's api key. The mount tree comes from the app
 * settings (`mounts`, see settings.ts and mounts/mountTree.ts).
 */

/** Failure-feedback config (channels back to herp). See NOTIFICATIONS.md. */
export interface INotifyConfig {
    /** Master switch. Default true. */
    enabled?: boolean;
    /** Suppress an identical (user, code, path) event for this long. Default 60 s. */
    throttleMs?: number;
    /** Hard cap of notifications per user per minute (flood guard). Default 10. */
    maxPerMinute?: number;
    /** Minimum severity for a USER notification (bell). Default "info". */
    minSeverity?: Severity;
    /** Also write the technical line to herp's system log. Default true. */
    log?: boolean;
}

// ── Mount configuration (app setting `mounts`) ──────────

/**
 * One node of a mount tree. The discriminator is which key is set:
 *
 * - `asset`     — asset field of the current RECORD; one structural folder
 *                 (named by `label`, default the field name) holding the
 *                 linked Asset files.
 * - `reference` — reference field of the current RECORD; every referenced
 *                 record becomes a sub-folder.
 * - `entity`    — an entity LIST: one folder (named `label`/`name`)
 *                 containing a folder per record matching `filter`.
 * - none        — a STATIC folder (no db query): just `name`/`label` and
 *                 `children` of further static/entity nodes.
 *
 * Static and entity nodes may only appear outside record levels (mount
 * root / inside static folders); asset and reference nodes only below a
 * record.
 */
export interface IMountChild {
    /** Static/entity nodes: technical name (stable path fallback). */
    name?: string;
    /**
     * Loop node: expands its `children` once per list item at config load —
     * the node itself creates NO folder. Inside the template
     * `{{context(list:/item)}}` is the current string item; object items
     * expose their properties (`{{context(list:/code)}}`). Runtime
     * expressions (`record:`, `currentUser:`) pass through untouched.
     */
    list?: Array<string | Record<string, unknown>>;
    /**
     * Folder name. Reference levels resolve it per referenced record —
     * `{{context(record:/path)}}` reads the record, `{{index}}` is the
     * 1-based list position. All other kinds use it as a fixed name.
     */
    label?: string;

    // — entity list —
    /** Entity as "<bundle>__<entity>" or { bundle, entity }. */
    entity?: string | { bundle: string; entity: string };
    /** Optional mingo filter (same shape as the content list endpoints). */
    filter?: Record<string, unknown>;
    /** Folder-name template per record of this list. */
    recordLabel?: string;
    /** Listing cap for THIS list; overrides inherited/global values. */
    listLimit?: number;
    /**
     * Order of the records, in herp's list sort shape: field key → 1 (ascending) or -1 (descending),
     * the first key first. It decides which records the cap keeps. Unset, herp lists the records
     * changed last first.
     */
    sort?: Record<string, 1 | -1>;
    /**
     * Tenant root: on an entity list over `system__tenants`, descending a
     * tenant folder scopes EVERYTHING below it to that tenant (sent as the
     * `X-Tenant` header). Access stays governed by the user's permissions —
     * tenant is only a data partition. Put such a node at the mount root, its
     * `children` being the normal per-tenant tree.
     */
    tenantScope?: boolean;

    // — reference level —
    reference?: string;

    // — embedded-items level —
    /**
     * Field name of a `FieldMultiple(items: document|block)` on the current
     * record: every embedded element becomes a sub-folder. `label` resolves
     * per element (`{{context(record:/path)}}` reads the element,
     * `{{index}}` is its 1-based position; default is the position).
     * `children` descend into the element (asset/reference/items levels).
     */
    items?: string;

    // — asset level —
    asset?: string;
    /** AssetType hid enforced on `PUT` of new files. */
    assetType?: string;
    /** FieldMultiple(items: asset) ⇒ true (default). A single FieldAsset
     *  (one file) ⇒ false. */
    multiple?: boolean;

    // — dynamic asset level —
    /**
     * Field name of a `dynamicDocumentValues` on the current record: every
     * ASSET entry of the record's EFFECTIVE runtime schema (resolved from
     * the referenced record, inheritance included) becomes an asset folder —
     * `fieldType: asset` holds one file, a `multiple` of asset items holds
     * many. The AssetType gate for uploads comes from the entry definition,
     * so no per-folder config is needed.
     */
    dynamicAssets?: string;
    /**
     * Where the runtime schema lives: the sibling REFERENCE field on the
     * current record and the schema field on the record it references — the
     * same pair the values field's own configuration (`schemaSource`)
     * carries. Required alongside `dynamicAssets`.
     */
    schemaSource?: { referenceField: string; schemaField: string };

    children?: Array<IMountChild>;
}

/**
 * A mount is the same node shape with a required unique `name`. With
 * `entity` set it lists records directly (flat form); without it acts as
 * a static folder over its `children`.
 */
export interface IMountConfig extends IMountChild {
    name: string;
}

/** The configuration the resolver and the notifier read, made from the app settings (settings.ts). */
export interface IWebdavAppConfig {
    /** Not read. The old `app` block of config.json carried it. */
    id?: string;
    /** Cap of one folder listing (WebDAV has no paging). Default 200. */
    listLimit?: number;
    /**
     * Burst cache TTL for entity-list queries, in ms. A folder browse fans
     * out into many identical listing queries within milliseconds (macOS
     * probes each entry); this coalesces them into one and reuses the
     * result briefly. Default 1500. Set 0 to disable (fully live, more
     * queries); higher = fewer queries but staler listings.
     */
    listCacheTtlMs?: number;
    /** Log every request (method/path/status/ms) — diagnoses opaque client
     *  errors (Finder "-8058"). Off by default; noisy. */
    traceRequests?: boolean;
    /** Push failure reasons back to herp (user bell + admin log), since DAV
     *  clients hide the response body. See NOTIFICATIONS.md. */
    notifications?: INotifyConfig;
    mounts?: Array<IMountConfig>;
}

// ── Auth / connection ────────────────────────────────────────────────────

/** Credentials of the END USER, parsed from HTTP Basic auth. The password
 *  is the app password minted in herp ("<apiKeyId>.<secret>", the id being
 *  the 24-hex UserApiKeys record id); the username is informational. */
export interface IPrincipalCredentials {
    keyId: string;
    secret: string;
}

/** Connection block of the herp API (config.json → app.connection). */
export interface IApiConnection {
    host: string;
    port: number;
    routePrefix?: string;
}

// ── Virtual filesystem nodes ─────────────────────────────────────────────

/** One node of the virtual filesystem, shaped for a PROPFIND response. */
export interface IWebdavEntry {
    /** Path segment (already sanitized / suffixed). */
    name: string;
    collection: boolean;
    size?: number;
    mimeType?: string;
    /** Strong etag (blob checksum) — files only. */
    etag?: string;
    mtime?: string;
    ctime?: string;
    /** Backing Asset content hid — files only. */
    assetHid?: string;
    /** Ambient tenant scope of this node (X-Tenant for blob streaming). */
    tenant?: string;
}

export interface IResolveResult {
    node: IWebdavEntry;
    /** Present when resolved with depth 1 and the node is a collection. */
    children?: Array<IWebdavEntry>;
    /** True when the child listing was capped at the list limit. */
    truncated?: boolean;
}

export interface IPutResult {
    created: boolean;
    assetHid: string;
    etag?: string;
    size?: number;
}
