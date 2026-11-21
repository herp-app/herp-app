import type { Readable } from "node:stream";

/** @file The byte-storage contract of the blob store, its handle types and its not-found error. */

/**
 * Handle returned when bytes enter the blob store. The key is the sha256
 * content hash — identical bytes always map to the same key (dedup), and the
 * key doubles as an integrity checksum.
 */
export interface IBlobHandle {
    key: string;
    size: number;
}

/** Inclusive byte range for partial reads (HTTP Range / WebDAV GET). */
export interface IBlobRange {
    start: number;
    /** Inclusive end offset; omitted = until EOF. */
    end?: number;
}

export interface IBlobStat {
    size: number;
    /** Last modification of the stored blob — GC grace periods key off this. */
    mtimeMs: number;
}

/**
 * The byte-storage contract of the asset module. Implementations store raw,
 * content-addressed bytes and nothing else — filenames, mime types and all
 * other metadata live on the Asset content record. `DiskBlobStorage` is the
 * only implementation today. An S3/MinIO adapter can be added later behind
 * the same surface.
 *
 * Not to be confused with the document `StorageAdapter` (adapters/) — that
 * one persists schema-shaped documents, this one is bytes-only.
 */
export interface BlobStorageAdapter {
    /** Store a byte stream; resolves once the blob is durably written. */
    put(data: Readable): Promise<IBlobHandle>;
    /** Read a blob, optionally a byte range. Throws {@link BlobNotFoundError}. */
    getStream(key: string, range?: IBlobRange): Promise<Readable>;
    exists(key: string): Promise<boolean>;
    /** Throws {@link BlobNotFoundError} for unknown keys. */
    stat(key: string): Promise<IBlobStat>;
    /** Remove a blob; resolves silently when the key is already gone. */
    delete(key: string): Promise<void>;
    /** Iterate every stored key — the sweep side of mark-and-sweep GC. */
    listKeys(): AsyncIterable<string>;
}

/** Thrown on reads of keys that are not in the store. */
export class BlobNotFoundError extends Error {
    constructor(key: string) {
        super(`Blob not found: ${key}`);
        this.name = "BlobNotFoundError";
    }
}
