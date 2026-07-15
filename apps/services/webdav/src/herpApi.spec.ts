import { Readable } from "node:stream";
import { multipartBody } from "./herpApi.js";
import { parseContentHid, referencedHids } from "./resolver.js";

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
