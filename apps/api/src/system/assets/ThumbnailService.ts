import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, stat, unlink } from "node:fs/promises";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import type { IAssetPreview } from "herp-types";
import { isHidHex } from "herp-types";
import { getBlobConfig } from "../../serverconfig/index.js";

/**
 * @file The preview thumbnails of assets. It stores, finds and removes one thumbnail per asset in
 * its own folder, named by the id part of the asset hid.
 */

/** Mime types a preview image may carry, mapped to the stored extension. */
const EXTENSION_BY_MIME: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/svg+xml": "svg",
};


/** `<objectId>.<ext>` — nothing else may address the thumbnails directory. */
const KEY_PATTERN = /^[a-f0-9]{24}\.[a-z0-9]+$/;

/**
 * Per-asset preview thumbnails under `blobs.thumbnailsPath`
 * (`data/thumbnails` by default) — deliberately OUTSIDE the content-addressed
 * blob store: a thumbnail is derived, mutable (regenerating replaces it,
 * keyed by the asset's objectId) and not part of file history or GC. The
 * asset record carries the handle as `preview: {key, mimeType}`.
 */
class ThumbnailService {
    private static instance: ThumbnailService;

    public static getInstance(): ThumbnailService {
        if (!ThumbnailService.instance) {
            ThumbnailService.instance = new ThumbnailService();
        }
        return ThumbnailService.instance;
    }

    private constructor() {}

    private get _root(): string {
        return path.resolve(getBlobConfig().thumbnailsPath ?? "data/thumbnails");
    }

    /** Store/replace the thumbnail of an asset. Returns the record handle. */
    public async put(assetHid: string, mimeType: string, data: Readable): Promise<IAssetPreview> {
        const objectId = this._objectIdOf(assetHid);
        const extension = EXTENSION_BY_MIME[mimeType];
        if (!extension) {
            throw new Error(`Unsupported preview mime type: ${mimeType}`);
        }

        await mkdir(this._root, { recursive: true });
        // Regeneration may switch formats (png → webp) — drop stale siblings.
        await this._removeByObjectId(objectId);

        const key = `${objectId}.${extension}`;
        await pipeline(data, createWriteStream(path.join(this._root, key)));
        return { key, mimeType };
    }

    /** Stream a stored thumbnail; undefined when it does not exist. */
    public async getStream(key: string): Promise<Readable | undefined> {
        if (!KEY_PATTERN.test(key)) { return undefined; }
        const target = path.join(this._root, key);
        try {
            await stat(target);
        } catch {
            return undefined;
        }
        return createReadStream(target);
    }

    /**
     * Find the stored thumbnail of an asset by hid (core-generated thumbs
     * are addressed by objectId only — no handle on the record needed).
     */
    public async findByHid(assetHid: string): Promise<{ key: string; mimeType: string } | undefined> {
        const objectId = this._objectIdOf(assetHid);
        let entries: string[];
        try {
            entries = await readdir(this._root);
        } catch {
            return undefined;
        }
        const key = entries.find((entry) => entry.startsWith(`${objectId}.`) && KEY_PATTERN.test(entry));
        if (!key) { return undefined; }
        const extension = key.split(".").pop() ?? "";
        const mimeType = Object.entries(EXTENSION_BY_MIME).find(([, ext]) => ext === extension)?.[0] ?? "image/png";
        return { key, mimeType };
    }

    /** Remove the thumbnail(s) of an asset (delete cleanup). */
    public async remove(assetHid: string): Promise<void> {
        await this._removeByObjectId(this._objectIdOf(assetHid));
    }

    private async _removeByObjectId(objectId: string): Promise<void> {
        let entries: string[];
        try {
            entries = await readdir(this._root);
        } catch {
            return;
        }
        for (const entry of entries.filter((e) => e.startsWith(`${objectId}.`))) {
            await unlink(path.join(this._root, entry)).catch(() => undefined);
        }
    }

    private _objectIdOf(assetHid: string): string {
        const objectId = assetHid.split(".").pop() ?? "";
        if (!isHidHex(objectId)) {
            throw new Error(`Invalid asset hid for thumbnail: ${assetHid}`);
        }
        return objectId;
    }
}

export default ThumbnailService;
