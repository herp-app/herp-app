import { getBlobConfig } from "../../serverconfig/index.js";
import { consoleError } from "../utils/helper.js";
import DiskBlobStorage from "./DiskBlobStorage.js";
import type { Readable } from "node:stream";
import type { BlobStorageAdapter, IBlobHandle, IBlobRange, IBlobStat } from "./BlobStorageAdapter.js";

/**
 * A sweep only deletes blobs older than this — bytes are written before the
 * Asset record referencing them exists, so a fresh blob must never be
 * collected mid-upload.
 */
const DEFAULT_GC_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Marks the blob keys one module still references besides assets (e.g. files parked at workflow
 * tasks). It adds them to `referenced`; the asset module's mark asks every registered collector,
 * so the GC never needs to import the modules that park bytes.
 */
export type BlobReferenceCollector = (referenced: Set<string>) => Promise<void>;

export interface ISweepResult {
    scanned: number;
    deleted: number;
    skippedFresh: number;
}

/**
 * System-wide entry point to binary storage. Owns the configured
 * {@link BlobStorageAdapter} (content-addressed disk by default, see
 * `blobs.path` server config; S3/MinIO is the documented scale-out) and the
 * sweep half of mark-and-sweep GC: the asset module collects every
 * referenced key (Assets + Versions + the registered reference collectors =
 * the mark), {@link sweep} deletes what is stored but unreferenced.
 *
 * @file Binary storage entry point: the configured blob adapter, the registry of
 * modules that reference blob keys besides assets, and the sweep half of the GC.
 */
class BlobService {
    private static instance: BlobService;

    private _adapter?: BlobStorageAdapter;

    /** Reference collectors by module name (see {@link registerReferenceCollector}). */
    private readonly _collectors = new Map<string, BlobReferenceCollector>();

    public static getInstance(): BlobService {
        if (!BlobService.instance) {
            BlobService.instance = new BlobService();
        }
        return BlobService.instance;
    }

    /** Without an explicit adapter the config-selected disk store is used. */
    public init(adapter?: BlobStorageAdapter) {
        this._adapter = adapter ?? new DiskBlobStorage(getBlobConfig().path);
    }

    public put(data: Readable): Promise<IBlobHandle> {
        return this._getAdapter().put(data);
    }

    public getStream(key: string, range?: IBlobRange): Promise<Readable> {
        return this._getAdapter().getStream(key, range);
    }

    public exists(key: string): Promise<boolean> {
        return this._getAdapter().exists(key);
    }

    public stat(key: string): Promise<IBlobStat> {
        return this._getAdapter().stat(key);
    }

    public delete(key: string): Promise<void> {
        return this._getAdapter().delete(key);
    }

    public listKeys(): AsyncIterable<string> {
        return this._getAdapter().listKeys();
    }

    /** Register (or replace) the reference collector of a module that keeps blob keys outside
     *  the asset records; the mark half of the GC runs it (see {@link collectRegisteredReferences}). */
    public registerReferenceCollector(name: string, collector: BlobReferenceCollector): void {
        this._collectors.set(name, collector);
    }

    /** Run every registered reference collector into `referenced`. A failing collector is logged
     *  and the GC run is aborted: sweeping without its marks would delete bytes still in use. */
    public async collectRegisteredReferences(referenced: Set<string>): Promise<void> {
        for (const [name, collector] of this._collectors) {
            try {
                await collector(referenced);
            } catch (error) {
                consoleError(`BlobService: reference collector "${name}" failed`, error);
                throw error;
            }
        }
    }

    /**
     * Sweep half of mark-and-sweep GC: delete every stored blob that is not
     * in `referenced` and older than the grace period. Errors on single blobs
     * are logged and skipped so one bad file cannot abort the whole run.
     */
    public async sweep(referenced: Set<string>, options?: { graceMs?: number }): Promise<ISweepResult> {
        const graceMs = options?.graceMs ?? DEFAULT_GC_GRACE_MS;
        const now = Date.now();
        const result: ISweepResult = { scanned: 0, deleted: 0, skippedFresh: 0 };
        for await (const key of this.listKeys()) {
            result.scanned++;
            if (referenced.has(key)) continue;
            try {
                const stat = await this.stat(key);
                if (now - stat.mtimeMs < graceMs) {
                    result.skippedFresh++;
                    continue;
                }
                await this.delete(key);
                result.deleted++;
            } catch (error) {
                consoleError(`BlobService.sweep failed for ${key}`, error);
            }
        }
        return result;
    }

    private _getAdapter(): BlobStorageAdapter {
        if (!this._adapter) this.init();
        return this._adapter as BlobStorageAdapter;
    }
}

export default BlobService;
