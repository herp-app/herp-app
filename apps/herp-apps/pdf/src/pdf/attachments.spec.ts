import { describe, expect, it } from "@jest/globals";
import { readAttachments } from "./attachments.js";

/**
 * @file Specs of the attachments input: what a workflow may hand in, and the
 * clear message a wrong entry fails the node with.
 */
describe("readAttachments", () => {

    const xml = { filename: "factur-x.xml", content: "<rsm:Invoice>Müller</rsm:Invoice>", mimeType: "text/xml" };

    it("takes no attachments as an empty list", () => {
        expect(readAttachments(undefined)).toEqual([]);
        expect(readAttachments(null)).toEqual([]);
        expect(readAttachments("")).toEqual([]);
        expect(readAttachments([])).toEqual([]);
    });

    it("reads text content as UTF-8 and fills the defaults", () => {
        const [attachment] = readAttachments([xml]);

        expect(attachment).toEqual({
            filename: "factur-x.xml",
            data: Buffer.from("<rsm:Invoice>Müller</rsm:Invoice>", "utf8"),
            mimeType: "text/xml",
            relationship: "Unspecified",
        });
    });

    it("reads base64 content as bytes", () => {
        const bytes = Buffer.from([0, 1, 2, 250, 251, 252]);

        const [attachment] = readAttachments([{ filename: "data.bin", contentBase64: bytes.toString("base64"), mimeType: "application/octet-stream" }]);

        expect(attachment?.data.equals(bytes)).toBe(true);
    });

    it("takes the list as a JSON text too", () => {
        expect(readAttachments(JSON.stringify([xml]))).toHaveLength(1);
    });

    it("keeps description, relationship and modification date", () => {
        const [attachment] = readAttachments([{
            ...xml,
            description: "Factur-X invoice",
            relationship: "Alternative",
            modDate: "2026-12-07T10:00:00+01:00",
        }]);

        expect(attachment).toEqual(expect.objectContaining({
            description: "Factur-X invoice",
            relationship: "Alternative",
            modDate: new Date("2026-12-07T09:00:00Z"),
        }));
    });

    it("writes the mime type in lower case", () => {
        expect(readAttachments([{ ...xml, mimeType: "Text/XML" }])[0]?.mimeType).toBe("text/xml");
    });

    it("refuses what is no list", () => {
        expect(() => readAttachments({ filename: "a.xml" })).toThrow(/attachments must be a list/);
        expect(() => readAttachments("not json")).toThrow(/attachments must be a list/);
        expect(() => readAttachments([7])).toThrow(/attachments\[0\] must be an object/);
    });

    it("refuses a missing or unsafe filename", () => {
        expect(() => readAttachments([{ ...xml, filename: undefined }])).toThrow(/attachments\[0\]: the filename is missing/);
        expect(() => readAttachments([{ ...xml, filename: "../x.xml" }])).toThrow(/attachments\[0\]: the filename "..\/x.xml" may only/);
        expect(() => readAttachments([{ ...xml, filename: "rechnung-ä.xml" }])).toThrow(/may only/);
        expect(() => readAttachments([{ ...xml, filename: "x".repeat(130) }])).toThrow(/may only/);
    });

    it("refuses the same filename twice", () => {
        expect(() => readAttachments([xml, { ...xml, filename: "Factur-X.xml" }]))
            .toThrow(/attachments\[1\]: the filename "Factur-X.xml" is used twice/);
    });

    it("needs exactly one non-empty content", () => {
        expect(() => readAttachments([{ filename: "a.xml", mimeType: "text/xml" }]))
            .toThrow(/attachments\[0\] \(a.xml\): give the content as content \(text\) or contentBase64/);
        expect(() => readAttachments([{ ...xml, contentBase64: "AAAA" }])).toThrow(/not both/);
        expect(() => readAttachments([{ ...xml, content: "" }])).toThrow(/\(factur-x.xml\): the content is empty/);
        expect(() => readAttachments([{ ...xml, content: 12 }])).toThrow(/content must be a text/);
    });

    it("refuses content that is no base64", () => {
        expect(() => readAttachments([{ filename: "a.bin", contentBase64: "no base64!", mimeType: "application/octet-stream" }]))
            .toThrow(/contentBase64 is no valid base64/);
    });

    it("needs a mime type like text/xml", () => {
        expect(() => readAttachments([{ ...xml, mimeType: undefined }])).toThrow(/\(factur-x.xml\): the mimeType is missing/);
        expect(() => readAttachments([{ ...xml, mimeType: "xml" }])).toThrow(/the mimeType "xml" is no mime type/);
    });

    it("refuses an unknown relationship and names the known ones", () => {
        expect(() => readAttachments([{ ...xml, relationship: "Other" }]))
            .toThrow(/the relationship "Other" is none of Data, Source, Alternative, Supplement, Unspecified/);
    });

    it("refuses a modification date that is no date", () => {
        expect(() => readAttachments([{ ...xml, modDate: "yesterday" }])).toThrow(/the modDate "yesterday" is no date/);
    });

    it("refuses a description that is no text", () => {
        expect(() => readAttachments([{ ...xml, description: 3 }])).toThrow(/the description must be a text/);
    });
});
