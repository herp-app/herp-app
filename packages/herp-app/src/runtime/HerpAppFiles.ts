import type { IAppFileReference } from "herp-types";
import type HerpAppInstance from "./HerpAppInstance.js";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_FILE_ROUTE_PREFIX, APP_FILE_TOKEN_HEADER, FILE_REFERENCE_KINDS } from "herp-types";

/** How long a parked file stays fetchable when the author names no ttl. */
const DEFAULT_TTL_MS = 15 * 60 * 1000;

/** How often expired parks are swept. */
const SWEEP_INTERVAL_MS = 60 * 1000;

interface IParkedFile {
    path: string;
    token: string;
    filename: string;
    contentType: string;
    expiresAt: number;
}

/**
 * The park-and-hand-over side of the file contract: an app node that produced
 * a document publishes a small reference, the core fetches the bytes when a
 * node needs them (its Add-asset node). This keeps documents out of the
 * persisted job context and asset write permissions out of the app's
 * manifest — the core stores the file under the job's identity.
 *
 * Bytes go to disk, not memory: a park has to survive the app being restarted
 * between the node's answer and the core's fetch, and a batch of documents
 * must not sit in the heap. Deletion is by expiry, never on read — the engine
 * may re-execute a node after a runner reclaim, and that re-run has to find
 * the same file.
 */
export default class HerpAppFiles {

    private _files: Map<string, IParkedFile> = new Map();

    private _sweeper?: NodeJS.Timeout;

    /**
     * The fetch route is registered HERE, at construction — never lazily on the
     * first park. fastify freezes its routing once the server listens, and a
     * node parks its first file long after that: a lazy registration throws on
     * the first render and leaves every later park without a route to fetch
     * from. HerpAppInstance therefore creates this before it starts.
     */
    constructor(private _app: HerpAppInstance) {
        this._registerRoute();
    }

    /**
     * Park `data` and return the reference an app node publishes as its
     * output. The core resolves this app's host through the app registry, so
     * nothing here needs to know its own address.
     */
    public async park(data: Buffer | Readable, options: {
        filename: string;
        contentType?: string;
        /** Fetch window; defaults to 15 minutes. */
        ttlMs?: number;
    }): Promise<IAppFileReference> {
        const id = randomBytes(16).toString("hex");
        const directory = join(tmpdir(), "herp-app-files");
        await mkdir(directory, { recursive: true });
        const path = join(directory, id);

        if (Buffer.isBuffer(data)) {
            await writeFile(path, data);
        } else {
            // Streamed, so a large render never has to be buffered whole.
            await pipeline(data, createWriteStream(path));
        }
        const { size } = await stat(path);

        const parked: IParkedFile = {
            path,
            token: randomBytes(32).toString("hex"),
            filename: options.filename,
            contentType: options.contentType ?? "application/octet-stream",
            expiresAt: Date.now() + (options.ttlMs ?? DEFAULT_TTL_MS),
        };
        this._files.set(id, parked);
        this._startSweeper();

        return {
            kind: FILE_REFERENCE_KINDS.app,
            app: this._app.config.name,
            path: `${APP_FILE_ROUTE_PREFIX}/${id}`,
            token: parked.token,
            filename: parked.filename,
            contentType: parked.contentType,
            size,
            expiresAt: new Date(parked.expiresAt).toISOString(),
        };
    }

    /** Drop every park and stop the sweeper (app shutdown, tests). */
    public async clear(): Promise<void> {
        const parked = [...this._files.values()];
        this._files.clear();
        if (this._sweeper) {
            clearInterval(this._sweeper);
            this._sweeper = undefined;
        }
        await Promise.all(parked.map((file) => rm(file.path, { force: true })));
    }


    /**
     * Serves parked files on the CORE-facing listener — the same one the node
     * routes live on. Never on the public one: these bytes are meant for the
     * core's fetch, and an operator mapping the app's ingress port must not
     * publish them along with it.
     */
    private _registerRoute(): void {
        this._app.fastify.get<{ Params: { id: string } }>(
            `${APP_FILE_ROUTE_PREFIX}/:id`,
            async (req, res) => {
                const parked = this._files.get(req.params.id);
                // An unknown id and a wrong token answer alike: a caller
                // probing ids learns nothing from the difference.
                if (!parked || !this._tokenMatches(parked, req.headers[APP_FILE_TOKEN_HEADER])) {
                    return res.code(404).send({ error: "Unknown file" });
                }
                if (parked.expiresAt <= Date.now()) {
                    await this._drop(req.params.id);
                    return res.code(404).send({ error: "File expired" });
                }
                res.header("content-type", parked.contentType);
                res.header("content-disposition", `attachment; filename="${encodeURIComponent(parked.filename)}"`);
                // Return the reply after send() so fastify does not fulfill
                // the resolved undefined as a second, empty payload and cut
                // the still-piping stream.
                return res.send(createReadStream(parked.path));
            },
        );
    }


    /** Constant-time token comparison — the token is the only gate. */
    private _tokenMatches(parked: IParkedFile, presented: string | string[] | undefined): boolean {
        const value = Array.isArray(presented) ? presented[0] : presented;
        if (typeof value !== "string" || value.length !== parked.token.length) return false;
        return timingSafeEqual(Buffer.from(value), Buffer.from(parked.token));
    }


    private _startSweeper(): void {
        if (this._sweeper) return;
        this._sweeper = setInterval(() => {
            void this._sweep();
        }, SWEEP_INTERVAL_MS);
        // Never hold the process open just to sweep temporary files.
        this._sweeper.unref?.();
    }


    private async _sweep(): Promise<void> {
        const now = Date.now();
        for (const [id, parked] of [...this._files]) {
            if (parked.expiresAt <= now) await this._drop(id);
        }
    }


    private async _drop(id: string): Promise<void> {
        const parked = this._files.get(id);
        if (!parked) return;
        this._files.delete(id);
        await rm(parked.path, { force: true });
    }
}
