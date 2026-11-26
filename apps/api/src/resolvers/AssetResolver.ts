import { Readable } from "node:stream";
import type { IAsset, IAssetBlob } from "herp-types";
import type { IField } from "../system/fields/Field.js";
import type { IContent } from "../system/content/Content.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import type { IBlobRange, IBlobStat } from "../system/blobs/BlobStorageAdapter.js";
import type AssetType from "../system/assetTypes/AssetType.js";
import AssetService from "../system/assets/AssetService.js";
import ThumbnailGenerator from "../system/assets/ThumbnailGenerator.js";
import ThumbnailService from "../system/assets/ThumbnailService.js";
import AssetTypeService from "../system/assetTypes/AssetTypeService.js";
import BlobService from "../system/blobs/BlobService.js";
import ContentResolver from "./ContentResolver.js";
import DataError from "../system/systemLogMessages/DataError.js";
import FieldService from "../system/fields/FieldService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import type Field from "../system/fields/Field.js";
import Schema from "../system/schemas/Schema.js";
import User from "../system/user/User.js";
import UsageService from "../system/usages/UsageService.js";
import VersionService from "../system/versions/VersionService.js";
import { getFieldInstance } from "../system/fields/fields/index.js";

/**
 * @file The Asset resolver: uploads, blob and preview streams, byte replace and the metadata of an
 * asset. The metadata is written like record values: the preparation pass of a write runs first, so
 * time values get the zone of the asset's tenant, and the checked values are stored.
 */

const ASSET_BUNDLE = "system";
const ASSET_ENTITY = "assets";

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read an Asset",
    type: "allow",
    schema: `Asset`,
    actions: ["read"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create an Asset",
    type: "allow",
    schema: `Asset`,
    actions: ["create"],
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update an Asset",
    type: "allow",
    schema: `Asset`,
    actions: ["update"],
});

const permissionDelete = PermissionService.getInstance().createPermission({
    label: "Delete an Asset",
    type: "allow",
    schema: `Asset`,
    actions: ["delete"],
});


/**
 * Provider layer of the Asset module. Gates the byte-side (upload, blob and
 * preview streaming, byte-replace) through the `Asset` permission hierarchy;
 * the record side is delegated to ContentResolver, which enforces the
 * content permissions AND emits the content events that drive workflows,
 * versions and search — an Asset record must never be written around it.
 */
class AssetResolver {
    private static instance: AssetResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionRead);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionDelete);
    }

    public static getInstance(): AssetResolver {
        if (!AssetResolver.instance) {
            AssetResolver.instance = new AssetResolver();
        }
        return AssetResolver.instance;
    }


    /**
     * Upload: validate against the AssetType, store the bytes, create the
     * Asset record (fires create workflows/versions via ContentResolver).
     */
    public async upload(args: {
        user: User;
        assetType: string;
        filename: string;
        mimeType: string;
        data: Readable;
        meta?: IValues;
        tenant?: string;
    }): Promise<IValues> {
        const { user, filename, mimeType, data, meta, tenant } = args;
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, { assetType: args.assetType, filename });

        const assetType = this._requireAssetType(args.assetType);
        // The new record belongs to the request's tenant, so its time values take that tenant's zone.
        const builtMeta = meta ? await this._buildMeta(assetType, meta, tenant ? { tenant } : {}) : undefined;

        const blob = await AssetService.getInstance().storeBlob(assetType, filename, mimeType, data);

        return ContentResolver.getInstance().createContent({
            user,
            bundle: ASSET_BUNDLE,
            entity: ASSET_ENTITY,
            content: {
                assetType: assetType._hid.toString(),
                filename,
                blob,
                meta: builtMeta,
                // preview stays absent until the preview app writes one —
                // an explicit null would trip schema walkers on stored values.
            } as unknown as IContent,
            tenant,
        });
    }


    public async getById(args: { user: User; id: string; tenant?: string }): Promise<IValues> {
        const roles = await args.user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionRead, roles, {});
        return ContentResolver.getInstance().getContentById({
            user: args.user,
            bundle: ASSET_BUNDLE,
            entity: ASSET_ENTITY,
            id: args.id,
            tenant: args.tenant,
        });
    }


    /** Stream the original bytes (range-aware). */
    /**
     * The blob handle, filename and size of an asset — the permission check and
     * lookups of `getBlobStream` without opening a stream. For the range and
     * conditional-request headers a download resolves before it streams.
     */
    public async getBlobInfo(args: { user: User; id: string; tenant?: string }): Promise<{
        blob: IAssetBlob;
        filename: string;
        stat: IBlobStat;
    }> {
        const asset = await this.getById(args);
        const blob = asset.blob as IAssetBlob | undefined;
        if (!blob?.key) {
            throw new DataError({ message: `Asset ${args.id} has no stored blob`, readableOnUi: true, variant: "warning" });
        }
        const stat = await BlobService.getInstance().stat(blob.key);
        return { blob, filename: String(asset.filename ?? "file"), stat };
    }

    public async getBlobStream(args: { user: User; id: string; range?: IBlobRange; tenant?: string }): Promise<{
        stream: Readable;
        blob: IAssetBlob;
        filename: string;
        stat: IBlobStat;
    }> {
        const asset = await this.getById(args);
        const blob = asset.blob as IAssetBlob | undefined;
        if (!blob?.key) {
            throw new DataError({ message: `Asset ${args.id} has no stored blob`, readableOnUi: true, variant: "warning" });
        }
        const stat = await BlobService.getInstance().stat(blob.key);
        const stream = await BlobService.getInstance().getStream(blob.key, args.range);
        return { stream, blob, filename: String(asset.filename ?? "file"), stat };
    }

    /**
     * Stream the file bytes as they were at a specific version. Gated by Asset
     * `read` on the current asset (via getById) — whoever may read the asset may
     * download its history; no separate version permission is required. The blob
     * key is taken from the reconstructed point-in-time state (each version = a
     * content-addressed blob, so the bytes are still present in the store).
     */
    public async getVersionBlobStream(args: { user: User; id: string; versionId: string; range?: IBlobRange; tenant?: string }): Promise<{
        stream: Readable;
        blob: IAssetBlob;
        filename: string;
        stat: IBlobStat;
    }> {
        const asset = await this.getById(args);
        const reconstructed = await VersionService.getInstance().reconstruct(args.id, args.versionId);
        const blob = reconstructed?.blob as IAssetBlob | undefined;
        if (!blob?.key) {
            throw new DataError({ message: `Version ${args.versionId} of asset ${args.id} has no stored file`, readableOnUi: true, variant: "warning" });
        }
        const stat = await BlobService.getInstance().stat(blob.key);
        const stream = await BlobService.getInstance().getStream(blob.key, args.range);
        const filename = String(reconstructed?.filename ?? asset.filename ?? "file");
        return { stream, blob, filename, stat };
    }


    /**
     * Stream the preview thumbnail. Order: app-written thumbnail
     * (record `preview` handle) → core-generated thumbnail on disk →
     * lazy core generation (images + PDF, small webp — originals are NEVER
     * served as previews, remote clients must not pull full files) →
     * undefined (client falls back to the type icon/badge; special types
     * get their previews from their AssetType's previewService).
     */
    /** `key` identifies the preview bytes (content-addressed) — the route's ETag. */
    public async getPreviewStream(args: { user: User; id: string; tenant?: string }): Promise<{ stream: Readable; mimeType: string; key: string } | undefined> {
        const asset = await this.getById(args);

        const preview = asset.preview as { key?: string; mimeType?: string } | null | undefined;
        if (preview?.key) {
            const stream = await ThumbnailService.getInstance().getStream(preview.key);
            if (stream) { return { stream, mimeType: preview.mimeType ?? "image/png", key: preview.key }; }
        }

        const cached = await ThumbnailService.getInstance().findByHid(args.id);
        if (cached) {
            const stream = await ThumbnailService.getInstance().getStream(cached.key);
            if (stream) { return { stream, mimeType: cached.mimeType, key: cached.key }; }
        }

        const generated = await this._generateThumbnail(args.id, asset.blob as IAssetBlob | undefined);
        if (generated) {
            const stream = await ThumbnailService.getInstance().getStream(generated.key);
            if (stream) { return { stream, mimeType: generated.mimeType, key: generated.key }; }
        }

        return undefined;
    }

    /** In-flight core generations by asset hid — a gallery fires many first
     *  requests at once; each asset must render exactly once. */
    private _generating = new Map<string, Promise<{ key: string; mimeType: string } | undefined>>();

    /**
     * How many generations run at once, process-wide. Each one buffers its
     * source (up to MAX_SOURCE_BYTES) and renders through sharp or pdf.js;
     * a gallery of fifty uncached assets used to start fifty of them in the
     * same tick. The rest wait in line and reuse the dedupe above.
     */
    private static readonly GENERATION_CONCURRENCY = 3;
    private _generationSlotsInUse = 0;
    private _generationQueue: Array<() => void> = [];

    private _acquireGenerationSlot(): Promise<void> {
        if (this._generationSlotsInUse < AssetResolver.GENERATION_CONCURRENCY) {
            this._generationSlotsInUse++;
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            this._generationQueue.push(() => {
                this._generationSlotsInUse++;
                resolve();
            });
        });
    }

    private _releaseGenerationSlot(): void {
        this._generationSlotsInUse--;
        const next = this._generationQueue.shift();
        if (next) { next(); }
    }

    private _generateThumbnail(assetHid: string, blob: IAssetBlob | undefined): Promise<{ key: string; mimeType: string } | undefined> {
        if (!blob?.key || !ThumbnailGenerator.getInstance().canGenerate(blob.mimeType, blob.size)) {
            return Promise.resolve(undefined);
        }

        const inFlight = this._generating.get(assetHid);
        if (inFlight) { return inFlight; }

        const generation = (async () => {
            await this._acquireGenerationSlot();
            try {
                const source = await this._readBlob(blob.key);
                const thumbnail = await ThumbnailGenerator.getInstance().generate(source, blob.mimeType, assetHid);
                if (!thumbnail) { return undefined; }
                return await ThumbnailService.getInstance().put(assetHid, thumbnail.mimeType, Readable.from(thumbnail.buffer));
            } finally {
                this._releaseGenerationSlot();
            }
        })().finally(() => {
            this._generating.delete(assetHid);
        });

        this._generating.set(assetHid, generation);
        return generation;
    }

    private async _readBlob(key: string): Promise<Buffer> {
        const stream = await BlobService.getInstance().getStream(key);
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
            chunks.push(chunk as Buffer);
        }
        return Buffer.concat(chunks);
    }


    /**
     * Replace the bytes (and optionally the filename): new content-addressed
     * blob, record update carries the new key — the Versions module records
     * the old one, which IS the file history.
     */
    public async replaceBytes(args: {
        user: User;
        id: string;
        filename?: string;
        mimeType: string;
        data: Readable;
        tenant?: string;
    }): Promise<IValues> {
        const { user, id, mimeType, data, tenant } = args;
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, {});

        const existing = await this.getById({ user, id, tenant });
        const assetType = this._requireAssetType(String(existing.assetType ?? ""));
        const filename = args.filename ?? String(existing.filename ?? "");

        const blob = await AssetService.getInstance().storeBlob(assetType, filename, mimeType, data);

        const updated = await ContentResolver.getInstance().updateContent({
            user,
            bundle: ASSET_BUNDLE,
            entity: ASSET_ENTITY,
            id,
            content: { filename, blob } as unknown as Partial<IContent>,
            tenant,
        });

        // The cached core thumbnail still shows the OLD content — drop it so
        // the next preview request regenerates from the new bytes.
        await ThumbnailService.getInstance().remove(id).catch(() => undefined);

        return updated;
    }


    /** Update the author/extracted metadata (validated against the AssetType). */
    public async updateMeta(args: { user: User; id: string; meta: IValues; tenant?: string }): Promise<IValues> {
        const { user, id, meta, tenant } = args;
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, meta);

        const existing = await this.getById({ user, id, tenant });
        const assetType = this._requireAssetType(String(existing.assetType ?? ""));
        // The stored record names its tenant, so its time values take that tenant's zone.
        const builtMeta = await this._buildMeta(assetType, meta, existing);

        return ContentResolver.getInstance().updateContent({
            user,
            bundle: ASSET_BUNDLE,
            entity: ASSET_ENTITY,
            id,
            content: { meta: builtMeta } as unknown as Partial<IContent>,
            tenant,
        });
    }


    /**
     * Store a generated preview image (write-back target for the AssetType's
     * previewService, invoked from the on-create workflow). No AssetType
     * gate — previews are always images, independent of the asset's own
     * `allowed` rules.
     */
    public async setPreview(args: { user: User; id: string; mimeType: string; data: Readable; tenant?: string }): Promise<IValues> {
        const { user, id, mimeType, data, tenant } = args;
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, {});

        // Ensures the asset exists and the caller may read it.
        await this.getById({ user, id, tenant });

        const handle = await ThumbnailService.getInstance().put(id, mimeType, data);
        return ContentResolver.getInstance().updateContent({
            user,
            bundle: ASSET_BUNDLE,
            entity: ASSET_ENTITY,
            id,
            content: { preview: handle } as unknown as Partial<IContent>,
            tenant,
        });
    }


    /** Delete the record; the blob is left for the mark-and-sweep GC, the
     *  thumbnail (derived, outside the blob store) is removed directly. */
    public async delete(args: { user: User; id: string; tenant?: string }): Promise<IValues> {
        const roles = await args.user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionDelete, roles, {});

        // An asset may only be deleted once nothing references it — the user has
        // to clear all usages first. Counted system-level (all tenants, no read
        // filter) so no dangling reference is left behind. Surfaces as HTTP 409.
        const usageCount = await UsageService.getInstance().countUsages(args.id);
        if (usageCount > 0) {
            throw new DataError({
                message: `This asset is still used in ${usageCount} place(s). Remove those references before deleting it.`,
                readableOnUi: true,
                variant: "warning",
            });
        }

        const removed = await ContentResolver.getInstance().deleteContent({
            user: args.user,
            bundle: ASSET_BUNDLE,
            entity: ASSET_ENTITY,
            id: args.id,
            tenant: args.tenant,
        });
        await ThumbnailService.getInstance().remove(args.id).catch(() => undefined);
        return removed;
    }


    private _requireAssetType(hid: string): AssetType {
        const assetType = AssetTypeService.getInstance().getAssetTypeById(hid);
        if (!assetType) {
            throw new DataError({
                message: `AssetType "${hid}" does not exist`,
                readableOnUi: true,
                variant: "warning",
            });
        }
        return assetType;
    }

    /**
     * Check meta against the AssetType's author-defined fields by building
     * a synthetic schema from them (string entries = field-config hids, the
     * shape the entity designer produces; inline objects work too).
     * The preparation pass of a write runs first, with `record` as the values of
     * the asset record (its tenant gives the zone of time values). Gives the meta
     * to store: the declared fields as built, other keys as they were sent.
     */
    private async _buildMeta(assetType: AssetType, meta: IValues, record: IValues): Promise<IValues> {
        const fields = assetType.values.fields as Record<string, unknown> | undefined;
        if (!fields || Object.keys(fields).length === 0) { return meta; }

        // No hid: the meta is a part of the asset record, not a record of its own.
        const schema = new Schema("AssetMeta", { generateHid: false });
        const declared: Array<string> = [];
        for (const [name, definition] of Object.entries(fields)) {
            if (typeof definition === "string") {
                const field = FieldService.getInstance().getFieldById(definition);
                if (field) { schema.setField(name, field); declared.push(name); }
            } else if (definition && typeof definition === "object") {
                schema.setField(name, getFieldInstance(definition as IField) as unknown as Field);
                declared.push(name);
            }
        }
        const values = meta as IAsset["meta"] & IValues;
        const prepared = await schema.prepare(values, undefined, { rootValues: record });
        // Throws a readable validation error on mismatch.
        const built = schema.build(values, undefined, { prepared }).values;
        const builtDeclared = Object.fromEntries(Object.entries(built).filter(([name]) => declared.includes(name)));
        return { ...meta, ...builtDeclared };
    }
}

export default AssetResolver;
