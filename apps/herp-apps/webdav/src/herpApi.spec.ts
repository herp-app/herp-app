import { Readable } from "node:stream";
import Fastify, { type FastifyInstance } from "fastify";
import HerpApi, { multipartBody, type ApiRecord } from "./herpApi.js";
import { parseContentHid, referencedHids } from "./resolver.js";

/**
 * @file Specs of the herp API client and its helpers: the multipart body of an upload, the parsing
 * of content hids and references, and listing records past herp's cap of 500 records per request,
 * in the asked order (against a small fake herp that caps like the real one).
 */

async function collect(stream: Readable): Promise<string> {
    const chunks: Array<Buffer> = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8");
}

describe("multipartBody", () => {
    it("streams fields and the file part with one boundary", async () => {
        const { stream, contentType } = multipartBody(
            Readable.from([Buffer.from("PDFDATA")]),
            "angebot neu.pdf",
            "application/pdf",
            { assetType: "AssetType.6b0000000000000000000121" },
        );
        const boundary = /boundary=(.+)$/.exec(contentType)?.[1];
        expect(boundary).toBeDefined();

        const body = await collect(stream);
        expect(body).toContain(`--${boundary}\r\ncontent-disposition: form-data; name="assetType"\r\n\r\nAssetType.6b0000000000000000000121\r\n`);
        expect(body).toContain('name="file"; filename="angebot neu.pdf"');
        expect(body).toContain("content-type: application/pdf\r\n\r\nPDFDATA\r\n");
        expect(body.trimEnd().endsWith(`--${boundary}--`)).toBe(true);
    });

    it("escapes quotes and linebreaks in filenames", async () => {
        const { stream } = multipartBody(Readable.from([Buffer.from("x")]), 'we"ird\nname.pdf', "application/pdf");
        const body = await collect(stream);
        expect(body).toContain('filename="we%22ird name.pdf"');
    });
});

describe("parseContentHid", () => {
    it("parses bundle, entity and keeps the full hid", () => {
        expect(parseContentHid("Content__his__order.68b1f0000000000000a3f9c2")).toEqual({
            bundle: "his",
            entity: "order",
            hid: "Content__his__order.68b1f0000000000000a3f9c2",
        });
    });

    it("rejects non-content hids", () => {
        expect(parseContentHid("AssetType.6b0000000000000000000120")).toBeUndefined();
        expect(parseContentHid("Content__broken")).toBeUndefined();
    });
});

describe("referencedHids", () => {
    it("normalizes strings, populated objects and arrays", () => {
        expect(referencedHids("Content__a__b.000000000000000000000001")).toEqual(["Content__a__b.000000000000000000000001"]);
        expect(referencedHids({ _hid: "Content__a__b.000000000000000000000001" })).toEqual(["Content__a__b.000000000000000000000001"]);
        expect(
            referencedHids(["Content__a__b.000000000000000000000001", { _hid: "Content__a__b.000000000000000000000002" }, null]),
        ).toEqual(["Content__a__b.000000000000000000000001", "Content__a__b.000000000000000000000002"]);
        expect(referencedHids(undefined)).toEqual([]);
        expect(referencedHids(null)).toEqual([]);
    });
});

describe("listContent", () => {
    /** herp hands out at most this many records per request, however many are asked for. */
    const HERP_CAP = 500;
    const CREDENTIALS = { keyId: "key", secret: "s3cret" };

    let server: FastifyInstance;
    let api: HerpApi;
    let records: Array<ApiRecord>;
    let calls: Array<{ limit?: number; skip: number; sort?: string }>;
    /** Runs after each request, to change the records between two pages. */
    let afterRequest: () => void;

    beforeEach(async () => {
        records = Array.from({ length: 1234 }, (_value, index) => ({ _hid: `Content__crm__customer.${String(index).padStart(24, "0")}` }));
        calls = [];
        afterRequest = () => undefined;
        server = Fastify({ logger: false });
        server.get<{ Querystring: { limit?: string; skip?: string; sort?: string } }>("/api/content/crm/customer", (request, reply) => {
            const asked = request.query.limit ? Number(request.query.limit) : undefined;
            const skip = request.query.skip ? Number(request.query.skip) : 0;
            calls.push({ limit: asked, skip, sort: request.query.sort });
            const limit = asked === undefined ? undefined : Math.min(asked, HERP_CAP);
            const data = records.slice(skip, limit === undefined ? undefined : skip + limit);
            const length = records.length;
            afterRequest();
            reply.send({ data, length });
        });
        await server.listen({ port: 0, host: "127.0.0.1" });
        const address = server.server.address();
        const port = typeof address === "object" && address ? address.port : 0;
        api = new HerpApi({ host: "http://127.0.0.1", port, routePrefix: "/api" });
    });

    afterEach(async () => {
        await server.close();
    });

    it("pages past herp's cap of 500 records per request up to the limit", async () => {
        const result = await api.listContent(CREDENTIALS, "crm", "customer", { limit: 2000 });
        expect(result.data.map((record) => record._hid)).toEqual(records.map((record) => record._hid));
        expect(result.length).toBe(1234);
        expect(calls).toEqual([{ limit: 500, skip: 0 }, { limit: 500, skip: 500 }, { limit: 500, skip: 1000 }]);
    });

    it("asks only for what is missing up to the limit", async () => {
        const result = await api.listContent(CREDENTIALS, "crm", "customer", { limit: 700 });
        expect(result.data.map((record) => record._hid)).toEqual(records.slice(0, 700).map((record) => record._hid));
        expect(result.length).toBe(1234);
        expect(calls).toEqual([{ limit: 500, skip: 0 }, { limit: 200, skip: 500 }]);
    });

    it("sends the sort with every page, so the pages follow one order", async () => {
        await api.listContent(CREDENTIALS, "crm", "customer", { limit: 700, sort: { orderNo: -1 } });
        expect(calls.map((call) => call.sort)).toEqual(["{\"orderNo\":-1}", "{\"orderNo\":-1}"]);
    });

    it("sends no sort when none is asked for, so herp's order applies", async () => {
        await api.listContent(CREDENTIALS, "crm", "customer", { limit: 1 });
        expect(calls).toHaveLength(1);
        expect(calls[0].sort).toBeUndefined();
    });

    it("makes one request for a limit below the cap", async () => {
        const result = await api.listContent(CREDENTIALS, "crm", "customer", { limit: 1 });
        expect(result.data).toHaveLength(1);
        expect(calls).toEqual([{ limit: 1, skip: 0 }]);
    });

    it("keeps a record once when it shows up on two pages", async () => {
        // A record changed while the pages load moves to the front, so the next page repeats one.
        afterRequest = () => {
            afterRequest = () => undefined;
            records = [records[800], ...records.slice(0, 800), ...records.slice(801)];
        };
        const result = await api.listContent(CREDENTIALS, "crm", "customer", { limit: 2000 });
        const hids = result.data.map((record) => String(record._hid));
        expect(new Set(hids).size).toBe(hids.length);
    });
});
