import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import * as path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { BlobNotFoundError } from "./BlobStorageAdapter.js";
import type { BlobStorageAdapter, IBlobHandle, IBlobRange, IBlobStat } from "./BlobStorageAdapter.js";

/** sha256 hex — anything else is rejected before touching the filesystem. */
const KEY_PATTERN = /^[a-f0-9]{64}$/;

/** In-flight uploads land here first; never a valid shard directory name. */
const TMP_DIR = ".tmp";

/**
 * Content-addressed blob store on the local filesystem:
 * `<root>/<sha[0:2]>/<sha[2:4]>/<sha>`. Uploads stream into a temp file while
 * hashing, then move atomically into place — a crash never leaves a partial
 * blob under a valid key, and re-uploading existing bytes is a no-op (dedup).
 * Stored files are immutable; only creation and GC deletion touch the tree.
 */
class DiskBlobStorage implements BlobStorageAdapter {
    private readonly _root: string;

    constructor(rootDir: string) {
        this._root = path.resolve(rootDir);
    }

    public async put(data: Readable): Promise<IBlobHandle> {
        const tmpPath = path.join(this._root, TMP_DIR, randomUUID());
        await mkdir(path.dirname(tmpPath), { recursive: true });

        const hash = createHash("sha256");
        let size = 0;
        const hasher = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
                hash.update(chunk);
                size += chunk.length;
                callback(null, chunk);
            },
        });

        try {
            await pipeline(data, hasher, createWriteStream(tmpPath, { flags: "wx" }));
            const key = hash.digest("hex");
            const target = this._pathFor(key);
            if (await this.exists(key)) {
                // Same content already stored — content-addressing dedup.
                await unlink(tmpPath);
            } else {
                await mkdir(path.dirname(target), { recursive: true });
                await rename(tmpPath, target);
            }
            return { key, size };
        } catch (error) {
            await unlink(tmpPath).catch(() => undefined);
            throw error;
        }
    }

    public async getStream(key: string, range?: IBlobRange): Promise<Readable> {
        const target = this._pathFor(key);
        if (!(await this.exists(key))) {
            throw new BlobNotFoundError(key);
        }
        return createReadStream(target, range ? { start: range.start, end: range.end } : {});
    }

    public async exists(key: string): Promise<boolean> {
        try {
            await stat(this._pathFor(key));
            return true;
        } catch {
            return false;
        }
    }

    public async stat(key: string): Promise<IBlobStat> {
        try {
            const stats = await stat(this._pathFor(key));
            return { size: stats.size, mtimeMs: stats.mtimeMs };
        } catch {
            throw new BlobNotFoundError(key);
        }
    }

    public async delete(key: string): Promise<void> {
        try {
            await unlink(this._pathFor(key));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") { throw error; }
        }
    }

    public async *listKeys(): AsyncIterable<string> {
        const shardPattern = /^[a-f0-9]{2}$/;
        let level1: string[];
        try {
            level1 = await readdir(this._root);
        } catch {
            return; // Store not created yet — nothing stored.
        }
        for (const first of level1.filter((d) => shardPattern.test(d))) {
            const level2 = await readdir(path.join(this._root, first)).catch(() => [] as string[]);
            for (const second of level2.filter((d) => shardPattern.test(d))) {
                const files = await readdir(path.join(this._root, first, second)).catch(() => [] as string[]);
                for (const file of files.filter((f) => KEY_PATTERN.test(f))) {
                    yield file;
                }
            }
        }
    }

    private _pathFor(key: string): string {
        if (!KEY_PATTERN.test(key)) {
            throw new Error(`Invalid blob key: ${key}`);
        }
        return path.join(this._root, key.slice(0, 2), key.slice(2, 4), key);
    }
}

export default DiskBlobStorage;
