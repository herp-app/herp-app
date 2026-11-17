import { createWriteStream } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import type { IAssetBlob } from "herp-types";
import { contentTypeOf, hidHex, isHidOfType } from "herp-types";
import type AssetType from "../assetTypes/AssetType.js";
import type { ISweepResult } from "../blobs/BlobService.js";
import type { IValues } from "../fields/BaseCollection.js";
import BlobService from "../blobs/BlobService.js";
import ContentService from "../content/ContentService.js";
import CronService from "../cron/CronService.js";
import type { IFilter } from "../filters/Filter.js";
import FilterService from "../filters/FilterService.js";
import AssetTypeService from "../assetTypes/AssetTypeService.js";
import VersionService from "../versions/VersionService.js";
import VersionSnapshotService from "../versions/VersionSnapshotService.js";
import DataError from "../systemLogMessages/DataError.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { getBlobConfig } from "../../serverconfig/index.js";
import { consoleError, consoleLog } from "../utils/helper.js";

/**
 * @file Byte side of the asset module: validated blob intake, the mark half of the blob GC
 * (asset records, version history and the keys of BlobService's registered reference
 * collectors), version pruning, the disaster-recovery manifest and the folder export.
 */

const ASSET_BUNDLE = "system";
const ASSET_ENTITY = "assets";
const VERSION_BUNDLE = "system";
const VERSION_ENTITY = "versions";
const PAGE_SIZE = 500;

/** Content-hash keys are sha256 hex — used to mine referenced keys out of
 *  version diffs/snapshots without knowing their exact JSON shape. */
const BLOB_KEY_PATTERN = /\b[a-f0-9]{64}\b/g;

/**
 * Byte-side of the Asset module: validated blob intake, the mark half of
 * mark-and-sweep GC, the disaster-recovery manifest and the folder export.
 *
 * Asset *records* are deliberately not written here — record CRUD goes
 * through ContentResolver (the Provider layer) so permissions, workflows and
 * versions fire like for any content.
 */
class AssetService {
    private static instance: AssetService;

    public static getInstance(): AssetService {
        if (!AssetService.instance) {
            AssetService.instance = new AssetService();
        }
        return AssetService.instance;
    }

    private constructor() {}

    /** Register the nightly GC + manifest job and the version-squash policy.
     *  Called at boot. */
    public init(): void {
        CronService.getInstance().register({
            name: "assets:gc",
            schedule: "0 4 * * *", // daily at 04:00
            runOnInit: false,
            handler: async () => {
                const pruned = await this.pruneAssetVersions();
                const result = await this.gc();
                consoleLog(`Asset GC: pruned ${pruned} version(s); scanned ${result.scanned}, deleted ${result.deleted}, fresh-skipped ${result.skippedFresh}`);
                await this.writeManifest();
            },
        });

        // Autosave squashing: byte-replaces of the same user within the
        // AssetType's window collapse into one version (see
        // IAssetTypeVersioning). Claims asset content only — for everything
        // else (undefined) the entity setting / system default applies. An
        // asset whose type is unknown falls back the same way.
        VersionService.getInstance().registerSquashWindowResolver(async (parentHid) => {
            if (!isHidOfType(parentHid, contentTypeOf(ASSET_BUNDLE, ASSET_ENTITY))) { return undefined; }
            const assetType = await this._assetTypeOf(parentHid);
            if (!assetType) { return undefined; }
            return assetType.versioningPolicy().squashWindowMinutes * 60 * 1000;
        });
    }

    /**
     * Version retention per AssetType policy (default lastN 10): prune the
     * excess/aged versions of every asset so their blobs become sweepable.
     * `full` keeps everything, `none` retains no versions at all.
     */
    public async pruneAssetVersions(): Promise<number> {
        let pruned = 0;
        for await (const asset of this._iterateContent(ASSET_BUNDLE, ASSET_ENTITY, {})) {
            try {
                const assetType = AssetTypeService.getInstance().getAssetTypeById(String(asset.assetType ?? ""));
                if (!assetType) { continue; }
                const policy = assetType.versioningPolicy();
                if (policy.mode === "full") { continue; }
                pruned += await VersionService.getInstance().pruneForParent({
                    parent: String(asset._hid),
                    ...(policy.mode === "none"
                        ? { all: true }
                        : {
                            keep: policy.keep,
                            maxAgeMs: policy.maxAgeDays !== undefined ? policy.maxAgeDays * 24 * 60 * 60 * 1000 : undefined,
                        }),
                });
            } catch (error) {
                consoleError(`AssetService: version pruning failed for ${String(asset._hid)}`, error);
            }
        }
        return pruned;
    }

    private async _assetTypeOf(assetHid: string) {
        try {
            const asset = await ContentService.getInstance().getByHerpId(new HerpId(assetHid));
            const assetTypeHid = String((asset.values as { assetType?: unknown }).assetType ?? "");
            return AssetTypeService.getInstance().getAssetTypeById(assetTypeHid);
        } catch {
            return undefined;
        }
    }

    /**
     * Validated blob intake: enforce the AssetType's `allowed` gate and
     * `constraints.maxBytes`, then store the bytes content-addressed. On a
     * size violation the already-written blob is NOT removed here — it may
     * be deduplicated content another Asset references; the GC sweeps it if
     * it stays orphaned.
     */
    public async storeBlob(assetType: AssetType, filename: string, mimeType: string, data: Readable): Promise<IAssetBlob> {
        if (!assetType.accepts(filename, mimeType)) {
            throw new DataError({
                message: `File "${filename}" (${mimeType}) is not allowed for asset type "${assetType.label}" — allowed extensions: ${assetType.allowed.extensions.join(", ")}`,
                readableOnUi: true,
                variant: "warning",
            });
        }

        const handle = await BlobService.getInstance().put(data);

        // Reject empty uploads — a 0-byte stream (broken upload, empty file)
        // must never create an Asset record. The written blob is the shared
        // empty-content blob; the GC sweeps it once nothing references it.
        if (handle.size === 0) {
            throw new DataError({
                message: `File "${filename}" is empty (0 bytes) and can not be stored.`,
                readableOnUi: true,
                variant: "warning",
            });
        }

        const maxBytes = (assetType.values.constraints as { maxBytes?: number } | undefined)?.maxBytes;
        if (maxBytes && handle.size > maxBytes) {
            throw new DataError({
                message: `File "${filename}" exceeds the maximum size of ${maxBytes} bytes for asset type "${assetType.label}"`,
                readableOnUi: true,
                variant: "warning",
            });
        }

        return { key: handle.key, size: handle.size, mimeType, checksum: handle.key };
    }


    // ── GC (mark half; BlobService.sweep is the sweep half) ─────────────

    /**
     * Collect every blob key the system still references: live Asset records
     * (blob + preview), the keys of the registered reference collectors
     * (BlobService) AND the version history of assets — a blob may only
     * be swept when no version points at it anymore. Otherwise the file
     * history would break.
     */
    public async collectReferencedBlobKeys(): Promise<Set<string>> {
        const referenced = new Set<string>();

        // Live asset records.
        for await (const asset of this._iterateContent(ASSET_BUNDLE, ASSET_ENTITY, {})) {
            const blob = asset.blob as IAssetBlob | undefined;
            if (blob?.key) { referenced.add(blob.key); }
            const preview = asset.preview as { key?: string } | undefined | null;
            if (preview?.key) { referenced.add(preview.key); }
        }

        // Version history of assets (light records carry the field diffs;
        // snapshots carry full states — mine both for hash-shaped keys).
        const parents = new Set<string>();
        const versionFilter = { parent: { $regex: `^${contentTypeOf(ASSET_BUNDLE, ASSET_ENTITY)}\\.` } };
        for await (const version of this._iterateContent(VERSION_BUNDLE, VERSION_ENTITY, versionFilter)) {
            if (typeof version.parent === "string") { parents.add(version.parent); }
            this._collectKeysFromText(JSON.stringify(version), referenced);
        }
        for (const parent of parents) {
            try {
                const snapshots = await VersionSnapshotService.getInstance().getForParent(parent);
                for (const snapshot of snapshots) {
                    if (typeof snapshot.snapshot === "string") {
                        this._collectKeysFromText(snapshot.snapshot, referenced);
                    }
                }
            } catch (error) {
                consoleError(`AssetService: snapshot scan failed for ${parent}`, error);
            }
        }

        // Keys other modules still hold (e.g. files parked at workflow tasks).
        await BlobService.getInstance().collectRegisteredReferences(referenced);

        return referenced;
    }

    /** Mark-and-sweep GC over the blob store. */
    public async gc(options?: { graceMs?: number }): Promise<ISweepResult> {
        const referenced = await this.collectReferencedBlobKeys();
        return BlobService.getInstance().sweep(referenced, options);
    }


    // ── Disaster recovery ────────────────────────────────────────────────

    /**
     * Write the recovery manifest next to the blob store: hash → filename /
     * assetType / mime / size / record hid. With it, a readable folder tree
     * can be rebuilt from the blob directory alone — no DB needed.
     */
    public async writeManifest(): Promise<string> {
        const entries: Record<string, IValues> = {};
        for await (const asset of this._iterateContent(ASSET_BUNDLE, ASSET_ENTITY, {})) {
            const blob = asset.blob as IAssetBlob | undefined;
            if (!blob?.key) { continue; }
            const assetType = AssetTypeService.getInstance().getAssetTypeById(String(asset.assetType ?? ""));
            entries[blob.key] = {
                _hid: String(asset._hid),
                filename: asset.filename,
                assetType: String(asset.assetType ?? ""),
                assetTypeName: assetType?.name ?? "unknown",
                mimeType: blob.mimeType,
                size: blob.size,
            } as IValues;
        }

        const manifestPath = path.join(path.resolve(getBlobConfig().path), "manifest.json");
        const tmpPath = `${manifestPath}.tmp`;
        await mkdir(path.dirname(manifestPath), { recursive: true });
        await writeFile(tmpPath, JSON.stringify({ generatedAt: new Date().toISOString(), blobs: entries }, null, 2));
        await rename(tmpPath, manifestPath);
        return manifestPath;
    }

    /**
     * Materialize all assets into a normal folder tree:
     * `<targetDir>/<assetTypeName>/<filename>` (name collisions get a short
     * hid suffix). Works against the live DB — the recovery path for a
     * running/restored system; total-DB-loss recovery uses the manifest.
     */
    public async exportAssets(targetDir: string): Promise<{ exported: number; missing: number }> {
        const usedNames = new Set<string>();
        let exported = 0;
        let missing = 0;

        for await (const asset of this._iterateContent(ASSET_BUNDLE, ASSET_ENTITY, {})) {
            const blob = asset.blob as IAssetBlob | undefined;
            if (!blob?.key) { continue; }

            const assetType = AssetTypeService.getInstance().getAssetTypeById(String(asset.assetType ?? ""));
            const dir = path.join(targetDir, assetType?.name ?? "unknown");
            await mkdir(dir, { recursive: true });

            const target = this._uniqueName(dir, String(asset.filename ?? blob.key), String(asset._hid), usedNames);
            try {
                const stream = await BlobService.getInstance().getStream(blob.key);
                await pipeline(stream, createWriteStream(target));
                exported++;
            } catch (error) {
                consoleError(`AssetService.export: blob missing for ${String(asset._hid)} (${blob.key})`, error);
                missing++;
            }
        }

        return { exported, missing };
    }

    private _uniqueName(dir: string, filename: string, hid: string, used: Set<string>): string {
        let candidate = path.join(dir, filename);
        if (used.has(candidate)) {
            const extension = path.extname(filename);
            const base = path.basename(filename, extension);
            const suffix = hidHex(hid).slice(-6);
            candidate = path.join(dir, `${base}-${suffix}${extension}`);
        }
        used.add(candidate);
        return candidate;
    }

    private _collectKeysFromText(text: string, into: Set<string>): void {
        for (const match of text.matchAll(BLOB_KEY_PATTERN)) {
            into.add(match[0]);
        }
    }

    /** Page through a content collection without tripping the unlimited-query path. */
    private async *_iterateContent(bundle: string, entity: string, filterFields: IValues): AsyncIterable<IValues> {
        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const filter = FilterService.getInstance().getFilterSchema(schema).build({ _hid: "", fields: filterFields } as unknown as IFilter);
        let skip = 0;
        while (true) {
            const page = await ContentService.getInstance().get(bundle, entity, {
                filter,
                limit: PAGE_SIZE,
                skip,
                sort: { createdAt: 1 },
            });
            for (const content of page.data) {
                yield content.cloneValues();
            }
            if (page.data.length < PAGE_SIZE) { return; }
            skip += PAGE_SIZE;
        }
    }
}

export default AssetService;
