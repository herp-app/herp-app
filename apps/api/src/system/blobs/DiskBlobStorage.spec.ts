import { createHash } from "node:crypto";
import { mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { Readable } from "node:stream";
import { BlobNotFoundError } from "./BlobStorageAdapter.js";
import BlobService from "./BlobService.js";
import DiskBlobStorage from "./DiskBlobStorage.js";

const streamOf = (text: string) => Readable.from([Buffer.from(text)]);

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

async function readAll(stream: Readable): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString();
}

describe("DiskBlobStorage", () => {
    let root: string;
    let store: DiskBlobStorage;

    beforeEach(async () => {
        root = await mkdtemp(path.join(tmpdir(), "herp-blobs-"));
        store = new DiskBlobStorage(root);
    });

    afterEach(async () => {
        await rm(root, { recursive: true, force: true });
    });

    it("stores bytes content-addressed and round-trips them", async () => {
        const handle = await store.put(streamOf("hello herp"));
        expect(handle.key).toBe(sha256("hello herp"));
        expect(handle.size).toBe(10);
        // Sharded layout <root>/aa/bb/<sha>.
        const target = path.join(root, handle.key.slice(0, 2), handle.key.slice(2, 4), handle.key);
        await expect(stat(target)).resolves.toBeTruthy();
        expect(await readAll(await store.getStream(handle.key))).toBe("hello herp");
    });

    it("deduplicates identical content", async () => {
        const first = await store.put(streamOf("same bytes"));
        const second = await store.put(streamOf("same bytes"));
        expect(second.key).toBe(first.key);
        expect(await store.exists(first.key)).toBe(true);
    });

    it("supports range reads", async () => {
        const { key } = await store.put(streamOf("0123456789"));
        expect(await readAll(await store.getStream(key, { start: 2, end: 5 }))).toBe("2345");
        expect(await readAll(await store.getStream(key, { start: 7 }))).toBe("789");
    });

    it("stats stored blobs and throws for unknown keys", async () => {
        const { key } = await store.put(streamOf("stat me"));
        const stats = await store.stat(key);
        expect(stats.size).toBe(7);
        expect(stats.mtimeMs).toBeGreaterThan(0);
        await expect(store.stat(sha256("missing"))).rejects.toBeInstanceOf(BlobNotFoundError);
        await expect(store.getStream(sha256("missing"))).rejects.toBeInstanceOf(BlobNotFoundError);
    });

    it("deletes idempotently", async () => {
        const { key } = await store.put(streamOf("delete me"));
        await store.delete(key);
        expect(await store.exists(key)).toBe(false);
        await expect(store.delete(key)).resolves.toBeUndefined();
    });

    it("rejects malformed keys before touching the filesystem", async () => {
        await expect(store.exists("../../etc/passwd")).resolves.toBe(false);
        await expect(store.getStream("not-a-sha")).rejects.toThrow("Invalid blob key");
        await expect(store.delete("AB" + "a".repeat(62))).rejects.toThrow("Invalid blob key");
    });

    it("lists all stored keys", async () => {
        const a = await store.put(streamOf("aaa"));
        const b = await store.put(streamOf("bbb"));
        const keys: string[] = [];
        for await (const key of store.listKeys()) keys.push(key);
        expect(keys.sort()).toEqual([a.key, b.key].sort());
    });
});

describe("BlobService.sweep", () => {
    let root: string;
    let service: BlobService;

    beforeEach(async () => {
        root = await mkdtemp(path.join(tmpdir(), "herp-blobs-gc-"));
        service = BlobService.getInstance();
        service.init(new DiskBlobStorage(root));
    });

    afterEach(async () => {
        await rm(root, { recursive: true, force: true });
    });

    const age = async (key: string) => {
        // Backdate the blob past any grace period.
        const target = path.join(root, key.slice(0, 2), key.slice(2, 4), key);
        const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
        await utimes(target, old, old);
    };

    it("deletes unreferenced blobs past the grace period and keeps the rest", async () => {
        const referenced = await service.put(streamOf("still in use"));
        const orphanOld = await service.put(streamOf("orphan old"));
        const orphanFresh = await service.put(streamOf("orphan fresh"));
        await age(referenced.key);
        await age(orphanOld.key);

        const result = await service.sweep(new Set([referenced.key]));

        expect(result).toEqual({ scanned: 3, deleted: 1, skippedFresh: 1 });
        expect(await service.exists(referenced.key)).toBe(true);
        expect(await service.exists(orphanOld.key)).toBe(false);
        expect(await service.exists(orphanFresh.key)).toBe(true);
    });
});
