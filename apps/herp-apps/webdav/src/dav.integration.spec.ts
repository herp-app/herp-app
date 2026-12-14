import Fastify, { type FastifyInstance } from "fastify";
import { Readable } from "node:stream";
import HerpApi from "./herpApi.js";
import WebdavResolver from "./resolver.js";
import LockManager from "./locks.js";
import { registerDavRoutes, type IDavDependencies } from "./dav.js";
import type { IWebdavAppConfig } from "./types.js";

/**
 * @file End-to-end specs of the DAV verbs against a mocked herp API: the folder kinds, naming,
 * the order of a listing, writes, locks, loops, tenants and failure messages, and settings saved
 * while the app runs.
 */

const KEY_ID = "660d1a0fefbaa42b368316dc";
const APP_PASSWORD = `${KEY_ID}.s3cret`;
const AUTH = `Basic ${Buffer.from(`user:${APP_PASSWORD}`).toString("base64")}`;
const BAD_AUTH = `Basic ${Buffer.from(`user:${"f".repeat(24)}.wrong`).toString("base64")}`;

const ORDER_1 = "Content__his__order.000000000000000000000001";
const POSITION_1 = "Content__his__position.0000000000000000000000aa";
const ASSET_1 = "Content__system__assets.00000000000000000000f001";

interface IMockState {
    records: Record<string, Record<string, unknown>>;
    uploads: Array<{ filename: string; body: string }>;
    updates: Array<{ path: string; body: Record<string, unknown> }>;
    deleted: Array<string>;
}

function freshState(): IMockState {
    return {
        records: {
            [ORDER_1]: {
                _hid: ORDER_1,
                orderNo: "9001",
                positions: [POSITION_1],
                updatedAt: "2026-07-07T10:00:00.000Z",
                createdAt: "2026-07-01T08:00:00.000Z",
            },
            [POSITION_1]: {
                _hid: POSITION_1,
                printFiles: [ASSET_1],
                updatedAt: "2026-07-07T10:00:00.000Z",
                createdAt: "2026-07-01T08:00:00.000Z",
            },
            [ASSET_1]: {
                _hid: ASSET_1,
                assetType: "AssetType.6b0000000000000000000121",
                filename: "angebot.pdf",
                blob: { key: "k1", size: 7, mimeType: "application/pdf", checksum: "c0ffee" },
                updatedAt: "2026-07-06T09:00:00.000Z",
                createdAt: "2026-07-02T09:00:00.000Z",
            },
        },
        uploads: [],
        updates: [],
        deleted: [],
    };
}

/** Minimal stand-in for the EXISTING generic herp endpoints. */
function buildMockApi(state: IMockState): FastifyInstance {
    const app = Fastify({ logger: false });

    app.addHook("onRequest", (request, reply, done) => {
        const auth = String(request.headers.authorization ?? "");
        if (!auth.includes(`keyId="${KEY_ID}"`)) {
            reply.status(401).send({ message: "Unauthenticated" });
            return;
        }
        done();
    });

    app.get("/api/content/his/order", (_request, reply) => {
        reply.send({ data: [state.records[ORDER_1]], length: 1 });
    });
    app.get<{ Params: { id: string } }>("/api/content/his/position/:id", (request, reply) => {
        const record = state.records[request.params.id];
        record ? reply.send(record) : reply.status(404).send({ message: "not found" });
    });
    app.put<{ Params: { id: string } }>("/api/content/:bundle/:entity/:id", (request, reply) => {
        const record = state.records[(request.params as { id: string }).id];
        if (!record) return reply.status(404).send({ message: "not found" });
        const body = request.body as Record<string, unknown>;
        Object.assign(record, body);
        state.updates.push({ path: request.url, body });
        return reply.send(record);
    });

    app.get<{ Params: { hid: string } }>("/api/assets/:hid", (request, reply) => {
        const record = state.records[request.params.hid];
        record ? reply.send(record) : reply.status(404).send({ message: "not found" });
    });
    app.get<{ Params: { hid: string } }>("/api/assets/:hid/blob", (request, reply) => {
        reply
            .status(200)
            .header("content-type", "application/pdf")
            .header("content-length", "7")
            .header("accept-ranges", "bytes")
            .send(Readable.from([Buffer.from("PDFDATA")]));
    });
    app.post("/api/assets", async (request, reply) => {
        const chunks: Array<Buffer> = [];
        for await (const chunk of request.raw) chunks.push(chunk as Buffer);
        const body = Buffer.concat(chunks).toString("utf8");
        const filename = /filename="([^"]+)"/.exec(body)?.[1] ?? "upload.bin";
        const hid = `Content__system__assets.00000000000000000000f00${state.uploads.length + 2}`;
        state.uploads.push({ filename, body });
        state.records[hid] = {
            _hid: hid,
            assetType: "AssetType.6b0000000000000000000121",
            filename,
            blob: { key: "k2", size: 3, mimeType: "application/pdf", checksum: "beef01" },
            updatedAt: "2026-07-07T11:00:00.000Z",
            createdAt: "2026-07-07T11:00:00.000Z",
        };
        reply.send(state.records[hid]);
    });
    app.put<{ Params: { hid: string } }>("/api/assets/:hid", async (request, reply) => {
        const record = state.records[request.params.hid];
        if (!record) return reply.status(404).send({ message: "not found" });
        const chunks: Array<Buffer> = [];
        for await (const chunk of request.raw) chunks.push(chunk as Buffer);
        state.updates.push({ path: request.url, body: { multipart: Buffer.concat(chunks).toString("utf8") } });
        record.blob = { key: "k3", size: 8, mimeType: "application/pdf", checksum: "beef02" };
        return reply.send(record);
    });
    app.delete<{ Params: { hid: string } }>("/api/assets/:hid", (request, reply) => {
        state.deleted.push(request.params.hid);
        delete state.records[request.params.hid];
        reply.send({});
    });
    app.get("/api/asset-types/AssetType.6b0000000000000000000121", (_request, reply) => {
        reply.send({ allowed: { extensions: ["pdf", "eps"] } });
    });

    // Raw body for multipart passthrough.
    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", (_request, payload, done) => done(null, payload));
    app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
        try {
            done(null, JSON.parse(body as string));
        } catch (error) {
            done(error as Error);
        }
    });

    return app;
}

const MOUNTS: IWebdavAppConfig = {
    id: "webdav",
    mounts: [
        {
            name: "production",
            label: "Production",
            entity: "his__order",
            recordLabel: "Order {{context(record:/orderNo)}}",
            children: [
                {
                    reference: "positions",
                    label: "Position {{index}}",
                    children: [
                        {
                            asset: "printFiles",
                            label: "Druckdateien",
                            assetType: "AssetType.6b0000000000000000000121",
                            multiple: true,
                        },
                    ],
                },
            ],
        },
    ],
};

describe("dav end-to-end against a mocked herp API", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let state: IMockState;

    beforeEach(async () => {
        state = freshState();
        mockApi = buildMockApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        dav = Fastify({ logger: false });
        for (const method of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(method, { hasBody: true });
        for (const method of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(method);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        const resolver = new WebdavResolver(api, MOUNTS);
        const locks = new LockManager();
        const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks, log });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    const ORDER_FOLDER = "Order 9001";
    const POSITION_FOLDER = "Position 1";
    const FILE_PATH = `/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien/angebot.pdf`;

    it("advertises class 1+2 compliance on OPTIONS", async () => {
        const response = await dav.inject({ method: "OPTIONS", url: "/dav" });
        expect(response.statusCode).toBe(200);
        expect(response.headers.dav).toBe("1, 2");
        expect(response.headers["ms-author-via"]).toBe("DAV");
    });

    it("rejects missing and foreign credentials with 401 + Basic challenge", async () => {
        const missing = await dav.inject({ method: "PROPFIND", url: "/dav", headers: { depth: "0" } });
        expect(missing.statusCode).toBe(401);
        expect(String(missing.headers["www-authenticate"])).toContain("Basic");

        const wrong = await dav.inject({ method: "PROPFIND", url: "/dav", headers: { depth: "0", authorization: BAD_AUTH } });
        expect(wrong.statusCode).toBe(401);
    });

    it("refuses PROPFIND depth infinity", async () => {
        const response = await dav.inject({ method: "PROPFIND", url: "/dav", headers: { authorization: AUTH } });
        expect(response.statusCode).toBe(403);
        expect(response.body).toContain("propfind-finite-depth");
    });

    it("lists mounts, records, references and files along the tree", async () => {
        const root = await dav.inject({ method: "PROPFIND", url: "/dav", headers: { authorization: AUTH, depth: "1" } });
        expect(root.statusCode).toBe(207);
        expect(root.body).toContain("<D:displayname>Production</D:displayname>");

        const mount = await dav.inject({ method: "PROPFIND", url: "/dav/Production", headers: { authorization: AUTH, depth: "1" } });
        expect(mount.body).toContain(`<D:displayname>${ORDER_FOLDER}</D:displayname>`);

        const order = await dav.inject({
            method: "PROPFIND",
            url: `/dav/Production/${encodeURIComponent(ORDER_FOLDER)}`,
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(order.body).toContain(`<D:displayname>${POSITION_FOLDER}</D:displayname>`);

        const folder = await dav.inject({
            method: "PROPFIND",
            url: `/dav/Production/${encodeURIComponent(ORDER_FOLDER)}/${encodeURIComponent(POSITION_FOLDER)}/Druckdateien`,
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(folder.statusCode).toBe(207);
        expect(folder.body).toContain("<D:displayname>angebot.pdf</D:displayname>");
        expect(folder.body).toContain("<D:getcontentlength>7</D:getcontentlength>");
        expect(folder.body).toContain('<D:getetag>"c0ffee"</D:getetag>');
    });

    it("streams file bytes on GET", async () => {
        const response = await dav.inject({ method: "GET", url: encodeURI(FILE_PATH), headers: { authorization: AUTH } });
        expect(response.statusCode).toBe(200);
        expect(response.body).toBe("PDFDATA");
        expect(response.headers["content-type"]).toBe("application/pdf");
    });

    it("answers HEAD from metadata without a blob roundtrip", async () => {
        const response = await dav.inject({ method: "HEAD", url: encodeURI(FILE_PATH), headers: { authorization: AUTH } });
        expect(response.statusCode).toBe(200);
        expect(response.headers["content-length"]).toBe("7");
        expect(String(response.headers.etag)).toContain("c0ffee");
    });

    it("creates a new file on PUT and links it into the field", async () => {
        const url = encodeURI(`/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien/layout.pdf`);
        const response = await dav.inject({
            method: "PUT",
            url,
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "NEWDATA",
        });
        expect(response.statusCode).toBe(201);
        expect(state.uploads[0]?.filename).toBe("layout.pdf");
        expect(state.uploads[0]?.body).toContain("NEWDATA");
        // Field link update ran against the position record.
        const linkUpdate = state.updates.find((update) => update.path.includes("/his/position/"));
        expect(linkUpdate?.body.printFiles).toEqual([ASSET_1, "Content__system__assets.00000000000000000000f002"]);
    });

    it("accepts an empty create as a 0-byte placeholder, then stores the real bytes", async () => {
        const dir = `/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien`;
        const filePath = `${dir}/neu.pdf`;

        // 1) Finder's first PUT is empty — herp can't store 0 bytes, so we hold
        //    it as a placeholder and DON'T upload anything yet.
        const create = await dav.inject({
            method: "PUT",
            url: encodeURI(filePath),
            headers: { authorization: AUTH, "content-length": "0" },
        });
        expect(create.statusCode).toBe(201);
        expect(state.uploads).toHaveLength(0);

        // 2) The placeholder is visible as a 0-byte file — in the folder listing
        //    and on its own stat/HEAD — so the client's post-create checks pass.
        const listing = await dav.inject({ method: "PROPFIND", url: encodeURI(dir), headers: { authorization: AUTH, depth: "1" } });
        expect(listing.body).toContain("<D:displayname>neu.pdf</D:displayname>");
        expect(listing.body).toContain("<D:getcontentlength>0</D:getcontentlength>");

        const stat = await dav.inject({ method: "PROPFIND", url: encodeURI(filePath), headers: { authorization: AUTH, depth: "0" } });
        expect(stat.statusCode).toBe(207);
        expect(stat.body).toContain("<D:getcontentlength>0</D:getcontentlength>");

        const head = await dav.inject({ method: "HEAD", url: encodeURI(filePath), headers: { authorization: AUTH } });
        expect(head.statusCode).toBe(200);
        expect(head.headers["content-length"]).toBe("0");

        // 3) The real bytes arrive — now the asset is created and linked, and
        //    the placeholder is gone.
        const write = await dav.inject({
            method: "PUT",
            url: encodeURI(filePath),
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "REALDATA",
        });
        expect(write.statusCode).toBe(201);
        expect(state.uploads[0]?.filename).toBe("neu.pdf");
        expect(state.uploads[0]?.body).toContain("REALDATA");
    });

    it("deletes an unwritten placeholder without calling the API", async () => {
        const dir = `/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien`;
        const filePath = `${dir}/tmp.pdf`;
        await dav.inject({ method: "PUT", url: encodeURI(filePath), headers: { authorization: AUTH, "content-length": "0" } });

        const del = await dav.inject({ method: "DELETE", url: encodeURI(filePath), headers: { authorization: AUTH } });
        expect(del.statusCode).toBe(204);
        expect(state.deleted).toEqual([]); // no backing asset ever existed

        const listing = await dav.inject({ method: "PROPFIND", url: encodeURI(dir), headers: { authorization: AUTH, depth: "1" } });
        expect(listing.body).not.toContain("tmp.pdf");
    });

    it("commits a macOS sandboxed safe-save (MKCOL → PUT → move-aside → commit → cleanup)", async () => {
        const dir = `/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien`;
        const file = `${dir}/angebot.pdf`;
        const tempDir = `${file}.sb-a36fad2c-9bJUcx`;
        const tempFile = `${tempDir}/angebot.pdf`;
        const backup = `${file}.sb-a36fad2c-vyLhKE`;

        // 1) Stage the new version in a temp sub-dir (allowed: it's in an asset
        //    folder). 2) Write the new bytes there — nothing reaches herp yet.
        expect((await dav.inject({ method: "MKCOL", url: encodeURI(tempDir), headers: { authorization: AUTH } })).statusCode).toBe(201);
        const stage = await dav.inject({
            method: "PUT",
            url: encodeURI(tempFile),
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "EDITEDPDF",
        });
        expect(stage.statusCode).toBe(201);
        expect(state.uploads).toHaveLength(0);
        expect(state.updates).toHaveLength(0);

        // The staged file serves its buffered bytes; the temp dir is listed.
        expect((await dav.inject({ method: "GET", url: encodeURI(tempFile), headers: { authorization: AUTH } })).body).toBe("EDITEDPDF");
        const dirList = await dav.inject({ method: "PROPFIND", url: encodeURI(dir), headers: { authorization: AUTH, depth: "1" } });
        expect(dirList.body).toContain("angebot.pdf.sb-a36fad2c-9bJUcx");

        // 3) Original is moved aside to a `.sb-…` backup sibling — this must NOT
        //    fail the extension gate and must NOT touch the real asset.
        const aside = await dav.inject({
            method: "MOVE",
            url: encodeURI(file),
            headers: { authorization: AUTH, destination: encodeURI(backup) },
        });
        expect(aside.statusCode).toBe(201);
        expect(state.updates).toHaveLength(0);

        // 4) The staged new version is moved into place — the one write to herp,
        //    a byte replace of the existing asset (not a new upload).
        const commit = await dav.inject({
            method: "MOVE",
            url: encodeURI(tempFile),
            headers: { authorization: AUTH, destination: encodeURI(file) },
        });
        expect([201, 204]).toContain(commit.statusCode);
        expect(state.uploads).toHaveLength(0);
        const replace = state.updates.find((update) => update.path.includes("/api/assets/"));
        expect(String(replace?.body.multipart)).toContain("EDITEDPDF");

        // 5) Tear down the temp dir and the backup — both in-memory only.
        expect((await dav.inject({ method: "DELETE", url: encodeURI(backup), headers: { authorization: AUTH } })).statusCode).toBe(204);
        expect((await dav.inject({ method: "DELETE", url: encodeURI(tempDir), headers: { authorization: AUTH } })).statusCode).toBe(204);
        expect(state.deleted).toEqual([]); // the real asset was never deleted
        const gone = await dav.inject({ method: "PROPFIND", url: encodeURI(dir), headers: { authorization: AUTH, depth: "1" } });
        expect(gone.body).not.toContain(".sb-a36fad2c");
    });

    it("replaces an existing file on PUT (same name)", async () => {
        const response = await dav.inject({
            method: "PUT",
            url: encodeURI(FILE_PATH),
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "REPLACED",
        });
        // Replace goes through PUT /api/assets/:hid (multipart), not upload+link.
        expect(response.statusCode).toBe(204);
        expect(state.uploads).toHaveLength(0);
    });

    it("swallows junk files without persisting", async () => {
        const response = await dav.inject({
            method: "PUT",
            url: encodeURI(`/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien/.DS_Store`),
            headers: { authorization: AUTH },
            payload: "noise",
        });
        expect(response.statusCode).toBe(201);
        expect(state.uploads).toHaveLength(0);

        const probe = await dav.inject({
            method: "PROPFIND",
            url: encodeURI(`/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien/.DS_Store`),
            headers: { authorization: AUTH, depth: "0" },
        });
        expect(probe.statusCode).toBe(404);
    });

    it("deletes a file (unlink + asset delete)", async () => {
        const response = await dav.inject({ method: "DELETE", url: encodeURI(FILE_PATH), headers: { authorization: AUTH } });
        expect(response.statusCode).toBe(204);
        expect(state.deleted).toEqual([ASSET_1]);
        const linkUpdate = state.updates.find((update) => update.path.includes("/his/position/"));
        expect(linkUpdate?.body.printFiles).toEqual([]);
    });

    it("renames within the folder via MOVE and keeps the extension gate", async () => {
        const forbidden = await dav.inject({
            method: "MOVE",
            url: encodeURI(FILE_PATH),
            headers: {
                authorization: AUTH,
                destination: encodeURI(`/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien/angebot.exe`),
            },
        });
        expect(forbidden.statusCode).toBe(403);

        const response = await dav.inject({
            method: "MOVE",
            url: encodeURI(FILE_PATH),
            headers: {
                authorization: AUTH,
                destination: encodeURI(`/dav/Production/${ORDER_FOLDER}/${POSITION_FOLDER}/Druckdateien/angebot-final.pdf`),
            },
        });
        expect(response.statusCode).toBe(201);
        const renameUpdate = state.updates.find((update) => update.path.includes("/system/assets/"));
        expect(renameUpdate?.body.filename).toBe("angebot-final.pdf");
    });

    it("refuses MKCOL and COPY (structure is config-derived)", async () => {
        const mkcol = await dav.inject({
            method: "MKCOL",
            url: encodeURI(`/dav/Production/${ORDER_FOLDER}/New Folder`),
            headers: { authorization: AUTH },
        });
        expect(mkcol.statusCode).toBe(403);

        const copy = await dav.inject({
            method: "COPY",
            url: encodeURI(FILE_PATH),
            headers: { authorization: AUTH, destination: encodeURI(`${FILE_PATH}.bak`) },
        });
        expect(copy.statusCode).toBe(403);
    });

    it("locks, blocks foreign writers, unlocks", async () => {
        const lock = await dav.inject({
            method: "LOCK",
            url: encodeURI(FILE_PATH),
            headers: { authorization: AUTH, timeout: "Second-120" },
            payload:
                '<?xml version="1.0"?><D:lockinfo xmlns:D="DAV:"><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype><D:owner>me</D:owner></D:lockinfo>',
        });
        expect(lock.statusCode).toBe(200);
        const token = String(lock.headers["lock-token"]).replace(/[<>]/g, "");
        expect(token).toContain("opaquelocktoken:");
        expect(lock.body).toContain("<D:timeout>Second-120</D:timeout>");

        // A different principal (other key id) must not write.
        const otherAuth = `Basic ${Buffer.from(`user:${"a".repeat(24)}.other`).toString("base64")}`;
        const blocked = await dav.inject({
            method: "PUT",
            url: encodeURI(FILE_PATH),
            headers: { authorization: otherAuth, "content-type": "application/pdf" },
            payload: "X",
        });
        expect(blocked.statusCode).toBe(423);

        const unlock = await dav.inject({
            method: "UNLOCK",
            url: encodeURI(FILE_PATH),
            headers: { authorization: AUTH, "lock-token": `<${token}>` },
        });
        expect(unlock.statusCode).toBe(204);
    });

    it("answers PROPPATCH with per-property 403", async () => {
        const response = await dav.inject({
            method: "PROPPATCH",
            url: encodeURI(FILE_PATH),
            headers: { authorization: AUTH },
            payload:
                '<?xml version="1.0"?><D:propertyupdate xmlns:D="DAV:" xmlns:Z="urn:x"><D:set><D:prop><Z:Author>Me</Z:Author></D:prop></D:set></D:propertyupdate>',
        });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("HTTP/1.1 403 Forbidden");
        expect(response.body).toContain("<Z:Author/>");
    });
});

// ── Static folders + nested entity lists + per-node listLimit ────────────

const PRODUCT_BANNER_XL = "Content__masterdata__products.0000000000000000000000b1";
const PRODUCT_BANNER_S = "Content__masterdata__products.0000000000000000000000b2";
const PRODUCT_A632 = "Content__masterdata__products.0000000000000000000000d1";

interface IProductsState {
    products: Array<Record<string, unknown>>;
    listCalls: Array<{ filter?: Record<string, unknown>; limit?: number; sort?: Record<string, 1 | -1> }>;
    updates: Array<Record<string, unknown>>;
}

/** Orders records like herp: by each key of the sort in turn, 1 ascending, -1 descending. */
function sortRecords(records: Array<Record<string, unknown>>, sort: Record<string, 1 | -1> | undefined): Array<Record<string, unknown>> {
    if (!sort) return records;
    return [...records].sort((a, b) => {
        for (const [key, direction] of Object.entries(sort)) {
            const order = String(a[key] ?? "").localeCompare(String(b[key] ?? ""));
            if (order !== 0) return order * direction;
        }
        return 0;
    });
}

function buildProductsApi(state: IProductsState): FastifyInstance {
    const app = Fastify({ logger: false });

    app.get<{ Querystring: { filter?: string; limit?: string; sort?: string } }>("/api/content/masterdata/products", (request, reply) => {
        const filter = request.query.filter
            ? (JSON.parse(request.query.filter) as { fields?: Record<string, { $regex?: string; $in?: Array<string> }> })
            : undefined;
        const limit = request.query.limit ? Number(request.query.limit) : undefined;
        const sort = request.query.sort ? (JSON.parse(request.query.sort) as Record<string, 1 | -1>) : undefined;
        state.listCalls.push({ filter, limit, sort });

        let matched = sortRecords(state.products, sort);
        for (const [field, condition] of Object.entries(filter?.fields ?? {})) {
            if (condition.$regex) {
                const regex = new RegExp(condition.$regex, "i");
                matched = matched.filter((product) => regex.test(String(product[field] ?? "")));
            }
            if (condition.$in) {
                matched = matched.filter((product) => condition.$in?.includes(String(product[field] ?? "")));
            }
        }
        reply.send({ data: matched.slice(0, limit ?? matched.length), length: matched.length });
    });

    app.get<{ Params: { id: string } }>("/api/content/masterdata/products/:id", (request, reply) => {
        const record = state.products.find((product) => String(product._hid) === request.params.id);
        record ? reply.send(record) : reply.status(404).send({ message: "not found" });
    });
    app.put<{ Params: { id: string } }>("/api/content/:bundle/:entity/:id", (request, reply) => {
        state.updates.push(request.body as Record<string, unknown>);
        reply.send({});
    });
    app.post("/api/assets", async (request, reply) => {
        for await (const _chunk of request.raw) { /* drain */ }
        reply.send({
            _hid: "Content__system__assets.00000000000000000000f0aa",
            filename: "upload.pdf",
            blob: { size: 1, mimeType: "application/pdf", checksum: "aa" },
        });
    });

    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", (_request, payload, done) => done(null, payload));
    app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
        try {
            done(null, JSON.parse(body as string));
        } catch (error) {
            done(error as Error);
        }
    });
    return app;
}

const NESTED_MOUNTS: IWebdavAppConfig = {
    id: "webdav",
    listLimit: 200,
    mounts: [
        {
            name: "products",
            label: "Produkte",
            children: [
                {
                    name: "banner",
                    label: "Banner",
                    entity: "masterdata__products",
                    filter: { fields: { title: { $regex: "banner" } } },
                    recordLabel: "{{context(record:/sku)}} - {{context(record:/title)}}",
                    children: [
                        { asset: "printFiles", label: "Druckdateien", assetType: "AssetType.9aa74532ac40609070c83d53", multiple: true },
                    ],
                },
                {
                    name: "daimler",
                    label: "Daimler",
                    children: [
                        {
                            name: "A632",
                            label: "A632",
                            entity: "masterdata__products",
                            filter: { fields: { skuCustomer: { $regex: "A632" } } },
                            recordLabel: "{{context(record:/skuCustomer)}} - {{context(record:/title)}}",
                            children: [
                                { asset: "printFiles", label: "Druckdateien", assetType: "AssetType.9aa74532ac40609070c83d53", multiple: true },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
};

describe("static folders and nested entity lists", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let resolver: WebdavResolver;
    let state: IProductsState;

    beforeEach(async () => {
        state = {
            products: [
                { _hid: PRODUCT_BANNER_XL, sku: "P-100", title: "Banner XL", printFiles: [] },
                { _hid: PRODUCT_BANNER_S, sku: "P-101", title: "Banner S", printFiles: [] },
                { _hid: PRODUCT_A632, sku: "P-200", skuCustomer: "A632-77", title: "Türschild", printFiles: [] },
            ],
            listCalls: [],
            updates: [],
        };
        mockApi = buildProductsApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        dav = Fastify({ logger: false });
        for (const method of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(method, { hasBody: true });
        for (const method of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(method);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        resolver = new WebdavResolver(api, NESTED_MOUNTS);
        const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks: new LockManager(), log });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    it("lists static children without touching the db", async () => {
        const response = await dav.inject({ method: "PROPFIND", url: "/dav/Produkte", headers: { authorization: AUTH, depth: "1" } });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("<D:displayname>Banner</D:displayname>");
        expect(response.body).toContain("<D:displayname>Daimler</D:displayname>");
        expect(state.listCalls).toHaveLength(0);
    });

    it("applies the node filter on nested entity lists", async () => {
        const banner = await dav.inject({ method: "PROPFIND", url: "/dav/Produkte/Banner", headers: { authorization: AUTH, depth: "1" } });
        expect(banner.body).toContain("P-100 - Banner XL");
        expect(banner.body).toContain("P-101 - Banner S");
        expect(banner.body).not.toContain("Türschild");

        const a632 = await dav.inject({
            method: "PROPFIND",
            url: "/dav/Produkte/Daimler/A632",
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(a632.body).toContain("A632-77 - Türschild");
        expect(a632.body).not.toContain("Banner XL");
    });

    it("walks through static levels down to a writable asset folder (old suffixed path still resolves)", async () => {
        // Deliberately the legacy "[shortId]"-suffixed folder name: paths
        // cached by clients from before the plain-name change must keep
        // working via the suffix match.
        const url = encodeURI("/dav/Produkte/Daimler/A632/A632-77 - Türschild [0000d1]/Druckdateien/plot.pdf");
        const response = await dav.inject({
            method: "PUT",
            url,
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "DATA",
        });
        expect(response.statusCode).toBe(201);
        expect(state.updates[0]?.printFiles).toEqual(["Content__system__assets.00000000000000000000f0aa"]);
    });

    it("honours per-node listLimit overrides (nearest wins)", async () => {
        const limited = new WebdavResolver(
            new HerpApi({ host: "http://127.0.0.1", port: (mockApi.server.address() as { port: number }).port, routePrefix: "/api" }),
            {
                ...NESTED_MOUNTS,
                mounts: [
                    {
                        name: "products",
                        label: "Produkte",
                        listLimit: 5,
                        children: [
                            {
                                name: "banner",
                                label: "Banner",
                                entity: "masterdata__products",
                                filter: { fields: { title: { $regex: "banner" } } },
                                listLimit: 1,
                                children: [],
                            },
                            {
                                name: "all",
                                label: "Alle",
                                entity: "masterdata__products",
                                children: [],
                            },
                        ],
                    },
                ],
            },
        );

        const banner = await limited.resolve({ keyId: KEY_ID, secret: "s3cret" }, "Produkte/Banner", 1);
        expect(banner.children).toHaveLength(1);
        expect(banner.truncated).toBe(true);
        expect(state.listCalls.find((call) => call.limit === 1)).toBeDefined();

        // The sibling without its own value inherits the mount's 5.
        await limited.resolve({ keyId: KEY_ID, secret: "s3cret" }, "Produkte/Alle", 1);
        expect(state.listCalls.find((call) => call.limit === 5)).toBeDefined();
    });

    it("sorts a listing by the node's sort before the limit cuts it", async () => {
        const banner = { fields: { title: { $regex: "banner" } } };
        const sorted = new WebdavResolver(
            new HerpApi({ host: "http://127.0.0.1", port: (mockApi.server.address() as { port: number }).port, routePrefix: "/api" }),
            {
                ...NESTED_MOUNTS,
                mounts: [
                    {
                        name: "products",
                        label: "Produkte",
                        children: [
                            // The same entity, filter and limit: only the sort tells the two listings apart.
                            { name: "first", label: "Erste", entity: "masterdata__products", filter: banner, recordLabel: "{{context(record:/sku)}}", listLimit: 1 },
                            { name: "last", label: "Letzte", entity: "masterdata__products", filter: banner, recordLabel: "{{context(record:/sku)}}", listLimit: 1, sort: { sku: -1 } },
                        ],
                    },
                ],
            },
        );
        const credentials = { keyId: KEY_ID, secret: "s3cret" };

        const first = await sorted.resolve(credentials, "Produkte/Erste", 1);
        const last = await sorted.resolve(credentials, "Produkte/Letzte", 1);

        expect(first.children?.map((entry) => entry.name)).toEqual(["P-100"]);
        expect(last.children?.map((entry) => entry.name)).toEqual(["P-101"]);
        expect(state.listCalls.map((call) => call.sort)).toEqual([undefined, { sku: -1 }]);
    });

    it("hides record levels from static contexts and vice versa", async () => {
        const rootProbe = await dav.inject({ method: "PROPFIND", url: "/dav/Produkte/Unknown", headers: { authorization: AUTH, depth: "0" } });
        expect(rootProbe.statusCode).toBe(404);
    });

    it("resolves a folder addressed with an NFD-decomposed umlaut (macOS Finder)", async () => {
        // "Türschild": the DB label is NFC (ü = U+00FC); macOS sends NFD
        // (u + U+0308 combining diaeresis). Byte-for-byte they differ — the
        // app must normalise both to NFC, else every umlaut folder 404s.
        const nfc = "A632-77 - Türschild".normalize("NFC");
        const nfd = "A632-77 - Türschild".normalize("NFD");
        expect(nfc).not.toBe(nfd); // sanity: the two encodings really differ

        const url = `/dav/Produkte/Daimler/A632/${encodeURIComponent(nfd)}/Druckdateien`;
        const response = await dav.inject({ method: "PROPFIND", url, headers: { authorization: AUTH, depth: "0" } });
        expect(response.statusCode).toBe(207);
    });
});

// ── Settings applied while the app runs ──────────────────────────────────

describe("settings saved while the app runs", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let resolver: WebdavResolver;
    let deps: IDavDependencies;
    let state: IProductsState;
    let traced: Array<unknown>;

    beforeEach(async () => {
        state = {
            products: [
                { _hid: PRODUCT_BANNER_XL, sku: "P-100", title: "Banner XL", printFiles: [] },
                { _hid: PRODUCT_BANNER_S, sku: "P-101", title: "Banner S", printFiles: [] },
            ],
            listCalls: [],
            updates: [],
        };
        mockApi = buildProductsApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        dav = Fastify({ logger: false });
        for (const method of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(method, { hasBody: true });
        for (const method of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(method);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        resolver = new WebdavResolver(api, { mounts: [] });
        traced = [];
        const log = { info: (obj: unknown) => { traced.push(obj); }, warn: () => undefined, error: () => undefined };
        deps = { api, resolver, locks: new LockManager(), log };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, deps);
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    const rootListing = async (): Promise<string> =>
        (await dav.inject({ method: "PROPFIND", url: "/dav", headers: { authorization: AUTH, depth: "1" } })).body;

    it("serves the folders of new settings without a restart, and drops the old ones", async () => {
        expect(await rootListing()).not.toContain("<D:displayname>Produkte</D:displayname>");

        resolver.configure(NESTED_MOUNTS);
        expect(await rootListing()).toContain("<D:displayname>Produkte</D:displayname>");

        resolver.configure({ mounts: [{ name: "other", label: "Andere", entity: "masterdata__products" }] });
        const listing = await rootListing();
        expect(listing).toContain("<D:displayname>Andere</D:displayname>");
        expect(listing).not.toContain("<D:displayname>Produkte</D:displayname>");
    });

    it("applies a new cache window and a new list limit", async () => {
        const credentials = { keyId: KEY_ID, secret: "s3cret" };
        resolver.configure({ ...NESTED_MOUNTS, listCacheTtlMs: 60_000 });
        await resolver.resolve(credentials, "Produkte/Banner", 1);
        await resolver.resolve(credentials, "Produkte/Banner", 1);
        expect(state.listCalls).toHaveLength(1);

        resolver.configure({ ...NESTED_MOUNTS, listCacheTtlMs: 0, listLimit: 1 });
        await resolver.resolve(credentials, "Produkte/Banner", 1);
        const banner = await resolver.resolve(credentials, "Produkte/Banner", 1);
        expect(state.listCalls).toHaveLength(3);
        expect(banner.children).toHaveLength(1);
    });

    it("switches the request trace on and off while the app runs", async () => {
        await rootListing();
        expect(traced).toHaveLength(0);

        deps.traceRequests = true;
        await rootListing();
        expect(traced).toEqual([expect.objectContaining({ method: "PROPFIND", url: "/dav", status: 207 })]);

        deps.traceRequests = false;
        await rootListing();
        expect(traced).toHaveLength(1);
    });
});

// ── Loop nodes (list + template children) ─────────────────────────────────

describe("list loop expansion end-to-end", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let state: IProductsState;

    beforeEach(async () => {
        state = {
            products: [
                { _hid: PRODUCT_A632, sku: "P-200", skuCustomer: "A632-77", title: "Türschild", printFiles: [] },
                { _hid: PRODUCT_BANNER_XL, sku: "P-100", skuCustomer: "A644-01", title: "Schild A644", printFiles: [] },
            ],
            listCalls: [],
            updates: [],
        };
        mockApi = buildProductsApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        dav = Fastify({ logger: false });
        for (const method of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(method, { hasBody: true });
        for (const method of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(method);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        const resolver = new WebdavResolver(api, {
            id: "webdav",
            mounts: [
                {
                    name: "daimler",
                    label: "Daimler",
                    children: [
                        {
                            list: ["A632", "A644"],
                            children: [
                                {
                                    name: "{{context(list:/item)}}",
                                    label: "{{context(list:/item)}}",
                                    entity: "masterdata__products",
                                    filter: { fields: { skuCustomer: { $regex: "{{context(list:/item)}}" } } },
                                    recordLabel: "{{context(record:/skuCustomer)}} - {{context(record:/title)}}",
                                    children: [],
                                },
                            ],
                        },
                    ],
                },
            ],
        });
        const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks: new LockManager(), log });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    it("lists one folder per list item", async () => {
        const response = await dav.inject({ method: "PROPFIND", url: "/dav/Daimler", headers: { authorization: AUTH, depth: "1" } });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("<D:displayname>A632</D:displayname>");
        expect(response.body).toContain("<D:displayname>A644</D:displayname>");
        expect(state.listCalls).toHaveLength(0);
    });

    it("each expanded folder filters by its own item and keeps record labels working", async () => {
        const a632 = await dav.inject({ method: "PROPFIND", url: "/dav/Daimler/A632", headers: { authorization: AUTH, depth: "1" } });
        expect(a632.body).toContain("A632-77 - Türschild");
        expect(a632.body).not.toContain("A644-01");

        const a644 = await dav.inject({ method: "PROPFIND", url: "/dav/Daimler/A644", headers: { authorization: AUTH, depth: "1" } });
        expect(a644.body).toContain("A644-01 - Schild A644");
        expect(state.listCalls.map((call) => (call.filter?.fields as Record<string, { $regex?: string }>)?.skuCustomer?.$regex)).toEqual([
            "A632",
            "A644",
        ]);
    });
});

// ── Embedded items (FieldMultiple items: document/block) ─────────────────

const INQUIRY_1 = "Content__his__inquiry.00000000000000000000c001";
const POSITION_IMAGE = "Content__system__assets.00000000000000000000f0e1";

interface IInquiryState {
    inquiry: Record<string, unknown>;
    updates: Array<Record<string, unknown>>;
    uploads: number;
    /** Raw multipart bodies of asset uploads (to assert the file part's content-type). */
    uploadTypes: Array<string>;
    /** Simulate an asset the principal cannot read (api answers 403). */
    hiddenAssets: Array<string>;
    deleted: Array<string>;
}

function buildInquiryApi(state: IInquiryState): FastifyInstance {
    const app = Fastify({ logger: false });

    app.get("/api/content/his/inquiry", (_request, reply) => {
        reply.send({ data: [state.inquiry], length: 1 });
    });
    app.get<{ Params: { id: string } }>("/api/content/his/inquiry/:id", (request, reply) => {
        request.params.id === INQUIRY_1 ? reply.send(state.inquiry) : reply.status(404).send({ message: "not found" });
    });
    app.put<{ Params: { id: string } }>("/api/content/his/inquiry/:id", (request, reply) => {
        const body = request.body as Record<string, unknown>;
        Object.assign(state.inquiry, body);
        state.updates.push(body);
        reply.send(state.inquiry);
    });
    app.get<{ Params: { hid: string } }>("/api/assets/:hid", (request, reply) => {
        if (state.hiddenAssets.includes(request.params.hid)) {
            reply.status(403).send({ message: "You don't have the permission" });
            return;
        }
        request.params.hid === POSITION_IMAGE
            ? reply.send({
                  _hid: POSITION_IMAGE,
                  filename: "foto.jpg",
                  blob: { size: 5, mimeType: "image/jpeg", checksum: "f0e1aa" },
              })
            : reply.status(404).send({ message: "not found" });
    });
    app.post("/api/assets", async (request, reply) => {
        const chunks: Array<Buffer> = [];
        for await (const chunk of request.raw) chunks.push(chunk as Buffer);
        const body = Buffer.concat(chunks).toString("utf8");
        state.uploads += 1;
        state.uploadTypes.push(body);
        // "strip-hid" simulates a permission-filtered create response (the
        // caller lacks content read on system assets → no _hid comes back).
        if (body.includes('filename="strip-hid')) {
            reply.send({ filename: "strip-hid.jpg" });
            return;
        }
        reply.send({
            _hid: "Content__system__assets.00000000000000000000f0e2",
            filename: "neu.jpg",
            blob: { size: 3, mimeType: "image/jpeg", checksum: "f0e2bb" },
        });
    });
    app.delete<{ Params: { hid: string } }>("/api/assets/:hid", (request, reply) => {
        state.deleted.push(request.params.hid);
        reply.send({});
    });

    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", (_request, payload, done) => done(null, payload));
    app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
        try {
            done(null, JSON.parse(body as string));
        } catch (error) {
            done(error as Error);
        }
    });
    return app;
}

describe("embedded items levels (multiple + document)", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let state: IInquiryState;

    beforeEach(async () => {
        state = {
            inquiry: {
                _hid: INQUIRY_1,
                inquiryNo: "1234",
                positions: [
                    { title: "Türschild", image: POSITION_IMAGE },
                    { title: "Banner", image: null },
                ],
            },
            updates: [],
            uploads: 0,
            uploadTypes: [],
            hiddenAssets: [],
            deleted: [],
        };
        mockApi = buildInquiryApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        dav = Fastify({ logger: false });
        for (const method of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(method, { hasBody: true });
        for (const method of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(method);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        const resolver = new WebdavResolver(api, {
            id: "webdav",
            mounts: [
                {
                    name: "inquiries",
                    label: "Inquiries",
                    entity: "his__inquiry",
                    recordLabel: "Inquiry {{context(record:/inquiryNo)}}",
                    children: [
                        {
                            items: "positions",
                            label: "{{index}} - {{context(record:/title)}}",
                            children: [
                                { asset: "image", label: "Bild", assetType: "AssetType.6a4c1555b59bf2519cdfe8e0", multiple: false },
                            ],
                        },
                    ],
                },
            ],
        });
        const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks: new LockManager(), log });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    const INQUIRY_FOLDER = "Inquiry 1234";

    it("lists one folder per embedded element", async () => {
        const response = await dav.inject({
            method: "PROPFIND",
            url: encodeURI(`/dav/Inquiries/${INQUIRY_FOLDER}`),
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("<D:displayname>1 - Türschild</D:displayname>");
        expect(response.body).toContain("<D:displayname>2 - Banner</D:displayname>");
    });

    it("lists and streams the asset inside an embedded element", async () => {
        const folder = await dav.inject({
            method: "PROPFIND",
            url: encodeURI(`/dav/Inquiries/${INQUIRY_FOLDER}/1 - Türschild/Bild`),
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(folder.statusCode).toBe(207);
        expect(folder.body).toContain("<D:displayname>foto.jpg</D:displayname>");
    });

    it("uploads into an empty embedded single-asset folder via the host record", async () => {
        // Deliberately octet-stream: the app must derive image/jpeg from
        // the filename, otherwise no thumbnail is ever generated.
        const response = await dav.inject({
            method: "PUT",
            url: encodeURI(`/dav/Inquiries/${INQUIRY_FOLDER}/2 - Banner/Bild/neu.jpg`),
            headers: { authorization: AUTH, "content-type": "application/octet-stream" },
            payload: "JPEG",
        });
        expect(response.statusCode).toBe(201);
        expect(state.uploads).toBe(1);
        expect(state.uploadTypes[0]).toContain("content-type: image/jpeg");

        // The whole positions array was rewritten on the inquiry, with the
        // new asset linked into the SECOND element only.
        const update = state.updates[0]?.positions as Array<Record<string, unknown>>;
        expect(update).toHaveLength(2);
        expect(update[0].image).toBe(POSITION_IMAGE);
        expect(update[1].image).toBe("Content__system__assets.00000000000000000000f0e2");
        expect(update[1].title).toBe("Banner");
    });

    it("never overwrites a single-field link that is merely unreadable", async () => {
        // The linked asset exists but the api hides it (permission glitch):
        // the folder LOOKS empty, yet a create-PUT must not orphan the link.
        state.hiddenAssets.push(POSITION_IMAGE);

        const probe = await dav.inject({
            method: "PROPFIND",
            url: encodeURI(`/dav/Inquiries/${INQUIRY_FOLDER}/1 - Türschild/Bild`),
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(probe.body).not.toContain("foto.jpg");

        const response = await dav.inject({
            method: "PUT",
            url: encodeURI(`/dav/Inquiries/${INQUIRY_FOLDER}/1 - Türschild/Bild/neu.jpg`),
            headers: { authorization: AUTH, "content-type": "image/jpeg" },
            payload: "JPEG",
        });
        expect(response.statusCode).toBe(403);
        expect(response.body).toContain("not readable");
        // The freshly uploaded asset was rolled back; the field kept its link.
        expect(state.deleted).toEqual(["Content__system__assets.00000000000000000000f0e2"]);
        expect(state.updates).toHaveLength(0);
        expect((state.inquiry.positions as Array<Record<string, unknown>>)[0].image).toBe(POSITION_IMAGE);
    });

    it("fails loud when the create response is permission-filtered (no _hid)", async () => {
        const response = await dav.inject({
            method: "PUT",
            url: encodeURI(`/dav/Inquiries/${INQUIRY_FOLDER}/2 - Banner/Bild/strip-hid.jpg`),
            headers: { authorization: AUTH, "content-type": "image/jpeg" },
            payload: "JPEG",
        });
        expect(response.statusCode).toBe(403);
        expect(response.body).toContain("content read permission");
        // No field link was attempted with a broken "undefined" value.
        expect(state.updates).toHaveLength(0);
    });

    it("deletes the asset of an embedded element (unlink in host array)", async () => {
        const response = await dav.inject({
            method: "DELETE",
            url: encodeURI(`/dav/Inquiries/${INQUIRY_FOLDER}/1 - Türschild/Bild/foto.jpg`),
            headers: { authorization: AUTH },
        });
        expect(response.statusCode).toBe(204);
        const update = state.updates[0]?.positions as Array<Record<string, unknown>>;
        expect(update[0].image).toBeNull();
        expect(update[1].title).toBe("Banner");
    });
});

// ── Dynamic asset folders (dynamicDocumentValues) ─────────────────────────

const OPOS_1 = "Content__his__orderPosition.00000000000000000000d001";
const OPOS_2 = "Content__his__orderPosition.00000000000000000000d002";
const PRODUCT_1 = "Content__masterdata__product.00000000000000000000d101";
const SPEC_FILE = "Content__system__assets.00000000000000000000f0d1";
const SPEC_FILE_NEW = "Content__system__assets.00000000000000000000f0d2";

interface IDynamicState {
    positions: Array<Record<string, unknown>>;
    /** The product's EFFECTIVE runtime schema, as the api would compose it. */
    schema: Record<string, unknown>;
    updates: Array<Record<string, unknown>>;
    deleted: Array<string>;
}

function buildDynamicApi(state: IDynamicState): FastifyInstance {
    const app = Fastify({ logger: false });

    app.get("/api/content/his/orderPosition", (_request, reply) => {
        reply.send({ data: state.positions, length: state.positions.length });
    });
    app.get<{ Params: { id: string } }>("/api/content/his/orderPosition/:id", (request, reply) => {
        const record = state.positions.find((position) => position._hid === request.params.id);
        record ? reply.send(record) : reply.status(404).send({ message: "not found" });
    });
    app.put<{ Params: { id: string } }>("/api/content/his/orderPosition/:id", (request, reply) => {
        const record = state.positions.find((position) => position._hid === request.params.id);
        if (!record) return reply.status(404).send({ message: "not found" });
        const body = request.body as Record<string, unknown>;
        Object.assign(record, body);
        state.updates.push(body);
        return reply.send(record);
    });
    app.get<{ Params: { id: string; field: string } }>("/api/content/masterdata/product/:id/schema/:field", (request, reply) => {
        request.params.id === PRODUCT_1 && request.params.field === "productAttributes"
            ? reply.send({ own: {}, inherited: {}, schema: state.schema })
            : reply.status(404).send({ message: "not found" });
    });
    app.get<{ Params: { hid: string } }>("/api/assets/:hid", (request, reply) => {
        if (request.params.hid === SPEC_FILE) {
            reply.send({ _hid: SPEC_FILE, filename: "druck.pdf", blob: { size: 5, mimeType: "application/pdf", checksum: "d1aa" } });
            return;
        }
        request.params.hid === SPEC_FILE_NEW
            ? reply.send({ _hid: SPEC_FILE_NEW, filename: "neu.pdf", blob: { size: 3, mimeType: "application/pdf", checksum: "d2bb" } })
            : reply.status(404).send({ message: "not found" });
    });
    app.post("/api/assets", async (request, reply) => {
        for await (const _chunk of request.raw) { /* drain */ }
        reply.send({ _hid: SPEC_FILE_NEW, filename: "neu.pdf", blob: { size: 3, mimeType: "application/pdf", checksum: "d2bb" } });
    });
    app.delete<{ Params: { hid: string } }>("/api/assets/:hid", (request, reply) => {
        state.deleted.push(request.params.hid);
        reply.send({});
    });
    app.get("/api/asset-types/AssetType.6b0000000000000000000121", (_request, reply) => {
        reply.send({ allowed: { extensions: ["pdf", "eps"] } });
    });

    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", (_request, payload, done) => done(null, payload));
    app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
        try {
            done(null, JSON.parse(body as string));
        } catch (error) {
            done(error as Error);
        }
    });
    return app;
}

describe("dynamic asset folders (dynamicDocumentValues)", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let state: IDynamicState;

    beforeEach(async () => {
        state = {
            positions: [
                {
                    _hid: OPOS_1,
                    posNo: "P-1",
                    product: PRODUCT_1,
                    specificationValues: { material: "Alu", printFiles: [SPEC_FILE] },
                },
                // No product reference yet — the record must simply show no
                // dynamic folders instead of failing.
                { _hid: OPOS_2, posNo: "P-2" },
            ],
            schema: {
                material: { fieldType: "string", label: "Material" },
                printFiles: {
                    fieldType: "multiple",
                    label: "Druckdaten",
                    items: { fieldType: "asset", label: "Druckdatei", assetType: "AssetType.6b0000000000000000000121" },
                },
                datasheet: { fieldType: "asset", label: "Datenblatt", assetType: "AssetType.6b0000000000000000000121" },
            },
            updates: [],
            deleted: [],
        };
        mockApi = buildDynamicApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        dav = Fastify({ logger: false });
        for (const method of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(method, { hasBody: true });
        for (const method of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(method);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        const resolver = new WebdavResolver(api, {
            id: "webdav",
            // No burst cache: the single-file test PUTs twice into the same
            // folder and the second walk must see the first PUT's link.
            listCacheTtlMs: 1,
            mounts: [
                {
                    name: "positions",
                    label: "Positions",
                    entity: "his__orderPosition",
                    recordLabel: "Position {{context(record:/posNo)}}",
                    children: [
                        {
                            dynamicAssets: "specificationValues",
                            schemaSource: { referenceField: "product", schemaField: "productAttributes" },
                        },
                    ],
                },
            ],
        });
        const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks: new LockManager(), log });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    it("lists one folder per ASSET entry of the effective schema", async () => {
        const response = await dav.inject({
            method: "PROPFIND",
            url: encodeURI("/dav/Positions/Position P-1"),
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("<D:displayname>Druckdaten</D:displayname>");
        expect(response.body).toContain("<D:displayname>Datenblatt</D:displayname>");
        expect(response.body).not.toContain("Material");
    });

    it("shows no dynamic folders while the schema reference is unset", async () => {
        const response = await dav.inject({
            method: "PROPFIND",
            url: encodeURI("/dav/Positions/Position P-2"),
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(response.statusCode).toBe(207);
        expect(response.body).not.toContain("Druckdaten");
    });

    it("lists the files linked in the values map", async () => {
        const response = await dav.inject({
            method: "PROPFIND",
            url: encodeURI("/dav/Positions/Position P-1/Druckdaten"),
            headers: { authorization: AUTH, depth: "1" },
        });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("<D:displayname>druck.pdf</D:displayname>");
    });

    it("uploads into a multi-asset entry — the nested write keeps sibling values", async () => {
        const response = await dav.inject({
            method: "PUT",
            url: encodeURI("/dav/Positions/Position P-1/Druckdaten/neu.pdf"),
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "PDF",
        });
        expect(response.statusCode).toBe(201);
        const written = state.updates[0]?.specificationValues as Record<string, unknown>;
        expect(written.material).toBe("Alu");
        expect(written.printFiles).toEqual([SPEC_FILE, SPEC_FILE_NEW]);
    });

    it("a single-asset entry holds ONE file", async () => {
        const first = await dav.inject({
            method: "PUT",
            url: encodeURI("/dav/Positions/Position P-1/Datenblatt/blatt.pdf"),
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "PDF",
        });
        expect(first.statusCode).toBe(201);
        expect((state.updates[0]?.specificationValues as Record<string, unknown>).datasheet).toBe(SPEC_FILE_NEW);

        const second = await dav.inject({
            method: "PUT",
            url: encodeURI("/dav/Positions/Position P-1/Datenblatt/zweites.pdf"),
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "PDF",
        });
        expect(second.statusCode).toBe(403);
        expect(second.body).toContain("single file");
    });

    it("deletes a file — unlinked inside the values map, asset removed", async () => {
        const response = await dav.inject({
            method: "DELETE",
            url: encodeURI("/dav/Positions/Position P-1/Druckdaten/druck.pdf"),
            headers: { authorization: AUTH },
        });
        expect(response.statusCode).toBe(204);
        const written = state.updates[0]?.specificationValues as Record<string, unknown>;
        expect(written.printFiles).toEqual([]);
        expect(written.material).toBe("Alu");
        expect(state.deleted).toEqual([SPEC_FILE]);
    });
});

// ── currentUser expressions inside filters ────────────────────────────────

const CURRENT_USER_HID = "Content__system__user.00000000000000000000ee01";

describe("currentUser filter resolution", () => {
    let mockApi: FastifyInstance;
    let resolver: WebdavResolver;
    let state: IProductsState & { infoCalls: number };

    beforeEach(async () => {
        state = {
            products: [
                { _hid: PRODUCT_BANNER_XL, sku: "P-100", title: "Banner XL", createdBy: CURRENT_USER_HID, printFiles: [] },
                { _hid: PRODUCT_BANNER_S, sku: "P-101", title: "Banner S", createdBy: "Content__system__user.00000000000000000000ee99", printFiles: [] },
            ],
            listCalls: [],
            updates: [],
            infoCalls: 0,
        };
        mockApi = buildProductsApi(state);
        mockApi.get("/api/users/info", (_request, reply) => {
            state.infoCalls += 1;
            reply.send({ user: { _hid: CURRENT_USER_HID, email: "me@herp.app" } });
        });
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        resolver = new WebdavResolver(new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" }), {
            id: "webdav",
            mounts: [
                {
                    name: "mine",
                    label: "Meine Produkte",
                    entity: "masterdata__products",
                    filter: { fields: { createdBy: { $in: ["{{context(currentUser:/_hid)}}"] } } },
                    recordLabel: "{{context(record:/sku)}}",
                    children: [],
                },
            ],
        });
    });

    afterEach(async () => {
        await mockApi.close();
    });

    it("resolves {{context(currentUser:/…)}} before querying", async () => {
        const result = await resolver.resolve({ keyId: KEY_ID, secret: "s3cret" }, "Meine Produkte", 1);

        expect(state.listCalls[0]?.filter).toEqual({ fields: { createdBy: { $in: [CURRENT_USER_HID] } } });
        expect(result.children?.map((child) => child.name)).toEqual(["P-100"]);
    });

    it("caches the user info per principal", async () => {
        await resolver.resolve({ keyId: KEY_ID, secret: "s3cret" }, "Meine Produkte", 1);
        await resolver.resolve({ keyId: KEY_ID, secret: "s3cret" }, "Meine Produkte", 1);
        expect(state.infoCalls).toBe(1);
    });

    it("leaves expression-free filters untouched (no info call)", async () => {
        const plain = new WebdavResolver(
            new HerpApi({ host: "http://127.0.0.1", port: (mockApi.server.address() as { port: number }).port, routePrefix: "/api" }),
            {
                id: "webdav",
                mounts: [
                    { name: "all", label: "Alle", entity: "masterdata__products", children: [] },
                ],
            },
        );
        await plain.resolve({ keyId: KEY_ID, secret: "s3cret" }, "Alle", 1);
        expect(state.infoCalls).toBe(0);
    });
});

// ── Concurrency, fast extension rejection, temp-file swallow ──────────────

const ORDER_C = "Content__his__order.0000000000000000000c0001";
const POSITION_C = "Content__his__position.0000000000000000000c00a1";

interface IConcurrencyState {
    order: Record<string, unknown>;
    position: Record<string, unknown>;
    /** Every POST /api/assets (upload) — its filename. */
    uploads: Array<string>;
    /** Sequential id source for created assets. */
    seq: number;
    /** How often GET /api/asset-types/:hid was hit (cache check). */
    assetTypeCalls: number;
}

/** Mock whose content read-modify-write has a real await gap, so a lost
 *  update WOULD occur without serialisation — the mutex regression guard. */
function buildConcurrencyApi(state: IConcurrencyState): FastifyInstance {
    const app = Fastify({ logger: false });

    const gap = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 8));

    app.get("/api/content/his/order", (_request, reply) => reply.send({ data: [state.order], length: 1 }));
    app.get<{ Params: { id: string } }>("/api/content/his/position/:id", async (request, reply) => {
        if (request.params.id !== POSITION_C) return reply.status(404).send({ message: "not found" });
        return reply.send(state.position);
    });
    app.get<{ Params: { id: string } }>("/api/content/:bundle/:entity/:id", async (request, reply) => {
        // Widen the read→write window so an unserialised writer would clobber.
        await gap();
        return reply.send(state.position);
    });
    app.put<{ Params: { id: string } }>("/api/content/:bundle/:entity/:id", async (request, reply) => {
        await gap();
        Object.assign(state.position, request.body as Record<string, unknown>);
        return reply.send(state.position);
    });

    app.get<{ Params: { hid: string } }>("/api/assets/:hid", (_request, reply) =>
        reply.send({ _hid: (_request.params as { hid: string }).hid, filename: "x.pdf", blob: { size: 1, mimeType: "application/pdf", checksum: "aa" } }),
    );
    app.get("/api/asset-types/AssetType.print", (_request, reply) => {
        state.assetTypeCalls += 1;
        reply.send({ allowed: { extensions: ["pdf", "eps"] } });
    });
    app.post("/api/assets", async (request, reply) => {
        const chunks: Array<Buffer> = [];
        for await (const chunk of request.raw) chunks.push(chunk as Buffer);
        const filename = /filename="([^"]+)"/.exec(Buffer.concat(chunks).toString("utf8"))?.[1] ?? "?";
        state.seq += 1;
        state.uploads.push(filename);
        reply.send({ _hid: `Content__system__assets.0000000000000000000c1${String(state.seq).padStart(3, "0")}`, filename, blob: { size: 1, mimeType: "application/pdf", checksum: "bb" } });
    });

    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", (_request, payload, done) => done(null, payload));
    app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
        try {
            done(null, JSON.parse(body as string));
        } catch (error) {
            done(error as Error);
        }
    });
    return app;
}

const CONCURRENCY_MOUNT: IWebdavAppConfig = {
    id: "webdav",
    mounts: [
        {
            name: "production",
            label: "Production",
            entity: "his__order",
            recordLabel: "Order {{context(record:/orderNo)}}",
            children: [
                {
                    reference: "positions",
                    label: "Pos {{index}}",
                    children: [{ asset: "printFiles", label: "Druckdateien", assetType: "AssetType.print", multiple: true }],
                },
            ],
        },
    ],
};

describe("concurrency, fast extension rejection, temp swallow", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let state: IConcurrencyState;

    beforeEach(async () => {
        state = {
            order: { _hid: ORDER_C, orderNo: "7000", positions: [POSITION_C] },
            position: { _hid: POSITION_C, printFiles: [] },
            uploads: [],
            seq: 0,
            assetTypeCalls: 0,
        };
        mockApi = buildConcurrencyApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        dav = Fastify({ logger: false });
        for (const method of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(method, { hasBody: true });
        for (const method of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(method);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        const resolver = new WebdavResolver(api, CONCURRENCY_MOUNT);
        const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks: new LockManager(), log });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    const FOLDER = "/dav/Production/Order 7000/Pos 1/Druckdateien";

    it("keeps every link when several files are dropped at once (no lost update)", async () => {
        const files = ["a.pdf", "b.pdf", "c.pdf", "d.pdf", "e.pdf"];
        const responses = await Promise.all(
            files.map((name) =>
                dav.inject({
                    method: "PUT",
                    url: encodeURI(`${FOLDER}/${name}`),
                    headers: { authorization: AUTH, "content-type": "application/pdf" },
                    payload: name,
                }),
            ),
        );

        expect(responses.every((r) => r.statusCode === 201)).toBe(true);
        expect(state.uploads.sort()).toEqual(files);
        // The decisive check: all five links survived the concurrent writes.
        expect((state.position.printFiles as Array<string>)).toHaveLength(5);
    });

    it("rejects a forbidden extension fast, before uploading", async () => {
        const response = await dav.inject({
            method: "PUT",
            url: encodeURI(`${FOLDER}/virus.exe`),
            headers: { authorization: AUTH, "content-type": "application/octet-stream" },
            payload: "MZ",
        });
        expect(response.statusCode).toBe(403);
        expect(response.body).toContain("pdf, eps");
        // No pointless upload happened, and nothing was linked.
        expect(state.uploads).toHaveLength(0);
        expect((state.position.printFiles as Array<string>)).toHaveLength(0);
    });

    it("swallows an editor/download temp file without persisting", async () => {
        const response = await dav.inject({
            method: "PUT",
            url: encodeURI(`${FOLDER}/big.pdf.crdownload`),
            headers: { authorization: AUTH, "content-type": "application/octet-stream" },
            payload: "partial",
        });
        expect(response.statusCode).toBe(201);
        expect(state.uploads).toHaveLength(0);
        expect((state.position.printFiles as Array<string>)).toHaveLength(0);
    });

    it("caches the asset type — one lookup across many uploads", async () => {
        for (const name of ["one.pdf", "two.pdf", "three.pdf"]) {
            await dav.inject({ method: "PUT", url: encodeURI(`${FOLDER}/${name}`), headers: { authorization: AUTH, "content-type": "application/pdf" }, payload: name });
        }
        expect(state.assetTypeCalls).toBeLessThanOrEqual(1);
    });
});

// ── Reverse listing: nested entity fetch scoped by the parent record ──────

const CUSTOMER_ACME = "Content__crm__customer.0000000000000000000ac001";
const CUSTOMER_GLOBEX = "Content__crm__customer.0000000000000000000g10be";
const ORDER_A1 = "Content__sales__order.0000000000000000000a10001";
const ORDER_A2 = "Content__sales__order.0000000000000000000a10002";
const ORDER_G1 = "Content__sales__order.0000000000000000000g10001";

interface IReverseState {
    customers: Array<Record<string, unknown>>;
    orders: Array<Record<string, unknown>>;
    /** Every order-list query's resolved filter (to assert scoping). */
    orderFilters: Array<unknown>;
    /** Hit counters (burst-cache single-flight check). */
    customerCalls: number;
    orderCalls: number;
}

function buildReverseApi(state: IReverseState): FastifyInstance {
    const app = Fastify({ logger: false });

    app.get("/api/content/crm/customer", (_request, reply) => {
        state.customerCalls += 1;
        reply.send({ data: state.customers, length: state.customers.length });
    });
    app.get<{ Querystring: { filter?: string } }>("/api/content/sales/order", (request, reply) => {
        const filter = request.query.filter ? (JSON.parse(request.query.filter) as { fields?: Record<string, { $eq?: string }> }) : undefined;
        state.orderCalls += 1;
        state.orderFilters.push(filter?.fields);
        let matched = state.orders;
        const customerEq = filter?.fields?.customer?.$eq;
        if (customerEq !== undefined) matched = matched.filter((o) => o.customer === customerEq);
        reply.send({ data: matched, length: matched.length });
    });

    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", (_request, payload, done) => done(null, payload));
    return app;
}

const REVERSE_MOUNT: IWebdavAppConfig = {
    id: "webdav",
    mounts: [
        {
            name: "customers",
            label: "Kunden",
            entity: "crm__customer",
            recordLabel: "{{context(record:/name)}}",
            children: [
                {
                    // Reverse listing: orders that reference THIS customer.
                    entity: "sales__order",
                    label: "Bestellungen",
                    filter: { fields: { customer: { $eq: "{{context(parent:/_hid)}}" } } },
                    recordLabel: "{{context(record:/orderNo)}}",
                    children: [],
                },
            ],
        },
    ],
};

describe("reverse listing (nested entity scoped by parent context)", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let state: IReverseState;

    beforeEach(async () => {
        state = {
            customers: [
                { _hid: CUSTOMER_ACME, name: "ACME" },
                { _hid: CUSTOMER_GLOBEX, name: "Globex" },
            ],
            orders: [
                { _hid: ORDER_A1, orderNo: "A-1", customer: CUSTOMER_ACME },
                { _hid: ORDER_A2, orderNo: "A-2", customer: CUSTOMER_ACME },
                { _hid: ORDER_G1, orderNo: "G-1", customer: CUSTOMER_GLOBEX },
            ],
            orderFilters: [],
            customerCalls: 0,
            orderCalls: 0,
        };
        mockApi = buildReverseApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const address = mockApi.server.address();
        const port = typeof address === "object" && address ? address.port : 0;

        dav = Fastify({ logger: false });
        for (const method of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(method, { hasBody: true });
        for (const method of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(method);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        const resolver = new WebdavResolver(api, REVERSE_MOUNT);
        const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks: new LockManager(), log });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    it("shows a 'Bestellungen' folder under each customer", async () => {
        const response = await dav.inject({ method: "PROPFIND", url: "/dav/Kunden/ACME", headers: { authorization: AUTH, depth: "1" } });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("<D:displayname>Bestellungen</D:displayname>");
    });

    it("lists only the parent customer's orders (filter scoped by parent hid)", async () => {
        const acme = await dav.inject({ method: "PROPFIND", url: "/dav/Kunden/ACME/Bestellungen", headers: { authorization: AUTH, depth: "1" } });
        expect(acme.statusCode).toBe(207);
        expect(acme.body).toContain("A-1");
        expect(acme.body).toContain("A-2");
        expect(acme.body).not.toContain("G-1");

        const globex = await dav.inject({ method: "PROPFIND", url: "/dav/Kunden/Globex/Bestellungen", headers: { authorization: AUTH, depth: "1" } });
        expect(globex.body).toContain("G-1");
        expect(globex.body).not.toContain("A-1");

        // The parent hid really reached the query filter, not the literal expression.
        expect(state.orderFilters).toContainEqual({ customer: { $eq: CUSTOMER_ACME } });
        expect(state.orderFilters).toContainEqual({ customer: { $eq: CUSTOMER_GLOBEX } });
        expect(JSON.stringify(state.orderFilters)).not.toContain("context(parent");
    });

    it("resolves a single order record folder under the reverse listing", async () => {
        const order = await dav.inject({
            method: "PROPFIND",
            url: encodeURI("/dav/Kunden/ACME/Bestellungen/A-1"),
            headers: { authorization: AUTH, depth: "0" },
        });
        expect(order.statusCode).toBe(207);
    });

    it("collapses a burst of identical probes into one query (single-flight)", async () => {
        // 8 concurrent identical PROPFINDs — the shape macOS produces when it
        // probes every folder for a "Contents" package dir.
        const responses = await Promise.all(
            Array.from({ length: 8 }, () =>
                dav.inject({ method: "PROPFIND", url: "/dav/Kunden/ACME/Bestellungen", headers: { authorization: AUTH, depth: "1" } }),
            ),
        );
        expect(responses.every((r) => r.statusCode === 207)).toBe(true);
        // All eight share the in-flight queries: one customer list, one order list.
        expect(state.customerCalls).toBe(1);
        expect(state.orderCalls).toBe(1);
    });
});

// ── Notifications: real failure through the DAV route fires both channels ──

import Notifier from "./notifier.js";

const CUST_N = "Content__crm__customer.0000000000000000000cn001";

interface INotifyState {
    bell: Array<{ message: string; severity?: string }>;
    log: Array<{ message: string; variant: string; category?: string }>;
}

function buildNotifyApi(state: INotifyState): FastifyInstance {
    const app = Fastify({ logger: false });

    // Minimal tree: one customer whose single-asset `logo` folder already
    // holds a file (getAsset below returns "existing.pdf").
    app.get("/api/content/crm/customer", (_r, reply) =>
        reply.send({ data: [{ _hid: CUST_N, name: "ACME", logo: "Content__system__assets.0000000000000000000c1099" }], length: 1 }),
    );
    app.get<{ Params: { hid: string } }>("/api/assets/:hid", (r, reply) =>
        reply.send({ _hid: r.params.hid, filename: "existing.pdf", blob: { size: 1, mimeType: "application/pdf", checksum: "a" } }),
    );

    // The two feedback channels — record what the notifier sends.
    app.post<{ Body: { message: string; severity?: string } }>("/api/notifications/user", (r, reply) => {
        state.bell.push(r.body);
        reply.send({ data: {} });
    });
    app.post<{ Body: { message: string; variant: string; category?: string } }>("/api/system-log-messages", (r, reply) => {
        state.log.push(r.body);
        reply.send({});
    });

    app.addContentTypeParser("application/json", { parseAs: "string" }, (_r, body, done) => {
        try { done(null, JSON.parse(body as string)); } catch (e) { done(e as Error); }
    });
    app.addContentTypeParser("*", (_r, payload, done) => done(null, payload));
    return app;
}

const NOTIFY_MOUNT: IWebdavAppConfig = {
    id: "webdav",
    notifications: { enabled: true, throttleMs: 60000 },
    mounts: [
        {
            name: "customers",
            label: "Kunden",
            entity: "crm__customer",
            recordLabel: "{{context(record:/name)}}",
            children: [
                // Single-asset folder that already holds one file (via getAsset above).
                { asset: "logo", label: "Logo", assetType: "AssetType.x", multiple: false },
            ],
        },
    ],
};

describe("notifications on failure (end to end)", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let state: INotifyState;

    const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 10));

    beforeEach(async () => {
        state = { bell: [], log: [] };
        mockApi = buildNotifyApi(state);
        // The customer record carries a linked logo asset so the folder is "occupied".
        mockApi.get("/api/content/crm/customer2", () => undefined); // keep types happy (unused)
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const port = (mockApi.server.address() as { port: number }).port;

        dav = Fastify({ logger: false });
        for (const m of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(m, { hasBody: true });
        for (const m of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(m);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        const resolver = new WebdavResolver(api, NOTIFY_MOUNT);
        const notifier = new Notifier(api, { info: () => undefined, warn: () => undefined, error: () => undefined }, NOTIFY_MOUNT.notifications);
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks: new LockManager(), notifier, log: { info: () => undefined, warn: () => undefined, error: () => undefined } });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    it("fires a user notification when a single-asset folder is already occupied", async () => {
        // The Logo folder holds "existing.pdf"; adding a second file is rejected.
        const response = await dav.inject({
            method: "PUT",
            url: encodeURI("/dav/Kunden/ACME/Logo/second.pdf"),
            headers: { authorization: AUTH, "content-type": "application/pdf" },
            payload: "DATA",
        });
        expect(response.statusCode).toBe(403);

        await flush(); // fire-and-forget delivery settles
        expect(state.bell).toHaveLength(1);
        expect(state.bell[0].severity).toBe("info");
        expect(state.bell[0].message).toContain("single file");
        // info is user-only → no admin log line.
        expect(state.log).toHaveLength(0);
    });
});

// ── Tenant root level: descending a tenant folder scopes X-Tenant ─────────

const TENANT_ACME = "Content__system__tenants.00000000000000000000ac01";
const TENANT_GLOBEX = "Content__system__tenants.0000000000000000000g10b1";

interface ITenantState {
    /** X-Tenant header seen on each GET /api/content/his/order call. */
    orderTenants: Array<string | undefined>;
    tenantListCalls: number;
}

function buildTenantApi(state: ITenantState): FastifyInstance {
    const app = Fastify({ logger: false });

    // The tenant registry is cross-tenant (queried with no X-Tenant).
    app.get("/api/content/system/tenants", (request, reply) => {
        state.tenantListCalls += 1;
        reply.send({ data: [{ _hid: TENANT_ACME, name: "ACME" }, { _hid: TENANT_GLOBEX, name: "Globex" }], length: 2 });
    });
    // Orders are tenant-scoped — return only the scoped tenant's order.
    app.get("/api/content/his/order", (request, reply) => {
        const xTenant = request.headers["x-tenant"] as string | undefined;
        state.orderTenants.push(xTenant);
        const byTenant: Record<string, unknown> = {
            [TENANT_ACME]: { _hid: "Content__his__order.000000000000000000000a01", orderNo: "A-1" },
            [TENANT_GLOBEX]: { _hid: "Content__his__order.000000000000000000000g01", orderNo: "G-1" },
        };
        const record = xTenant ? byTenant[xTenant] : undefined;
        reply.send({ data: record ? [record] : [], length: record ? 1 : 0 });
    });

    app.addContentTypeParser("*", (_r, payload, done) => done(null, payload));
    return app;
}

const TENANT_MOUNT: IWebdavAppConfig = {
    id: "webdav",
    mounts: [
        {
            name: "byTenant",
            label: "Mandanten",
            entity: "system__tenants",
            recordLabel: "{{context(record:/name)}}",
            tenantScope: true,
            children: [
                // A tenant folder's children are STATIC grouping folders — the
                // entity list sits one level below, still tenant-scoped.
                {
                    name: "orders",
                    label: "Bestellungen",
                    children: [
                        { entity: "his__order", label: "Alle", recordLabel: "{{context(record:/orderNo)}}", children: [] },
                    ],
                },
            ],
        },
    ],
};

describe("tenant root level (X-Tenant scoping)", () => {
    let mockApi: FastifyInstance;
    let dav: FastifyInstance;
    let state: ITenantState;

    beforeEach(async () => {
        state = { orderTenants: [], tenantListCalls: 0 };
        mockApi = buildTenantApi(state);
        await mockApi.listen({ port: 0, host: "127.0.0.1" });
        const port = (mockApi.server.address() as { port: number }).port;

        dav = Fastify({ logger: false });
        for (const m of ["PROPFIND", "PROPPATCH", "MKCOL", "LOCK"]) dav.addHttpMethod(m, { hasBody: true });
        for (const m of ["COPY", "MOVE", "UNLOCK"]) dav.addHttpMethod(m);

        const api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
        const resolver = new WebdavResolver(api, TENANT_MOUNT);
        const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
        await dav.register(async (scope) => {
            registerDavRoutes(scope, { api, resolver, locks: new LockManager(), log });
        });
        await dav.ready();
    });

    afterEach(async () => {
        await dav.close();
        await mockApi.close();
    });

    it("lists the tenants at the root level (no X-Tenant on the registry query)", async () => {
        const response = await dav.inject({ method: "PROPFIND", url: "/dav/Mandanten", headers: { authorization: AUTH, depth: "1" } });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("<D:displayname>ACME</D:displayname>");
        expect(response.body).toContain("<D:displayname>Globex</D:displayname>");
    });

    it("lists a tenant folder's static child folders", async () => {
        const response = await dav.inject({ method: "PROPFIND", url: "/dav/Mandanten/ACME", headers: { authorization: AUTH, depth: "1" } });
        expect(response.statusCode).toBe(207);
        expect(response.body).toContain("<D:displayname>Bestellungen</D:displayname>");
    });

    it("scopes everything below a tenant folder to that tenant (X-Tenant header)", async () => {
        const acme = await dav.inject({ method: "PROPFIND", url: "/dav/Mandanten/ACME/Bestellungen/Alle", headers: { authorization: AUTH, depth: "1" } });
        expect(acme.statusCode).toBe(207);
        expect(acme.body).toContain("A-1");
        expect(acme.body).not.toContain("G-1");

        const globex = await dav.inject({ method: "PROPFIND", url: "/dav/Mandanten/Globex/Bestellungen/Alle", headers: { authorization: AUTH, depth: "1" } });
        expect(globex.body).toContain("G-1");
        expect(globex.body).not.toContain("A-1");

        // The order queries carried each tenant's hid as X-Tenant — and the
        // cache keyed on tenant, so both actually ran (not one served the other).
        expect(state.orderTenants).toContain(TENANT_ACME);
        expect(state.orderTenants).toContain(TENANT_GLOBEX);
    });
});
