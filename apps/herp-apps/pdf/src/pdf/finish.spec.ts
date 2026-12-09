import { describe, expect, it } from "@jest/globals";
import {
    PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString,
    StandardFonts, decodePDFRawStream, rgb,
} from "pdf-lib";
import type { IPdfAttachment } from "./attachments.js";
import { PRODUCER, finishPdf, isPdfALevel } from "./finish.js";
import { srgbProfile } from "./iccProfile.js";

/**
 * @file Specs of the last step of a document: PDF/A-3b (output intent, XMP,
 * an info dictionary that agrees with it, the file identifier), embedded files
 * with their /AF entries, and a document that stays untouched when none of it
 * is asked for. pdf-lib reads the results back, no container needed.
 */
describe("finishPdf", () => {

    const DATE = new Date("2026-12-07T08:46:53.500Z");

    /** A pdf like the one Chromium prints: its own info dictionary, no XMP, no file identifier. */
    async function printed(options: { pages?: number; id?: string } = {}): Promise<Buffer> {
        const document = await PDFDocument.create({ updateMetadata: false });
        for (let index = 0; index < (options.pages ?? 1); index += 1) {
            document.addPage([595, 842]).drawRectangle({ x: 10, y: 10, width: 20, height: 20, color: rgb(0, 0.5, 1), opacity: 0.5 });
        }
        document.setTitle("053cd195-09bd-48a8-82d5-e859bd603d34.html");
        document.setCreator("HeadlessChrome/152.0.0.0");
        document.setProducer("Skia/PDF m152");
        if (options.id) {
            const id = PDFHexString.of(options.id);
            document.context.trailerInfo.ID = document.context.obj([id, id]);
        }
        return Buffer.from(await document.save());
    }

    const xml: IPdfAttachment = {
        filename: "factur-x.xml",
        data: Buffer.from("<rsm:CrossIndustryInvoice>Müller</rsm:CrossIndustryInvoice>", "utf8"),
        mimeType: "text/xml",
        description: "Factur-X invoice",
        relationship: "Alternative",
    };

    const load = (bytes: Buffer) => PDFDocument.load(bytes, { updateMetadata: false });

    function info(document: PDFDocument): PDFDict {
        return document.context.lookup(document.context.trailerInfo.Info, PDFDict);
    }

    function text(dict: PDFDict, key: string): string | undefined {
        const value = dict.get(PDFName.of(key));
        return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined;
    }

    function metadata(document: PDFDocument): { dict: PDFDict; xmp: string } | undefined {
        const stream = document.catalog.lookupMaybe(PDFName.of("Metadata"), PDFRawStream);
        return stream ? { dict: stream.dict, xmp: Buffer.from(stream.getContents()).toString("utf8") } : undefined;
    }

    /** The embedded files as the name tree lists them: name → file specification. */
    function embeddedFiles(document: PDFDocument): Array<[string, PDFDict]> {
        const names = document.catalog.lookupMaybe(PDFName.of("Names"), PDFDict);
        const tree = names?.lookupMaybe(PDFName.of("EmbeddedFiles"), PDFDict);
        const list = tree?.lookupMaybe(PDFName.of("Names"), PDFArray);
        const files: Array<[string, PDFDict]> = [];
        for (let index = 0; list && index < list.size(); index += 2) {
            files.push([list.lookup(index, PDFHexString, PDFString).decodeText(), list.lookup(index + 1, PDFDict)]);
        }
        return files;
    }

    it("returns the document untouched when nothing is asked for", async () => {
        const pdf = await printed();

        expect(await finishPdf(pdf, {})).toBe(pdf);
        expect(await finishPdf(pdf, { attachments: [], title: "Invoice" })).toBe(pdf);
    });

    it("knows PDF/A-3b and nothing else yet", () => {
        expect(isPdfALevel("PDF/A-3b")).toBe(true);
        expect(isPdfALevel("PDF/A-2b")).toBe(false);
        expect(isPdfALevel(undefined)).toBe(false);
    });

    describe("PDF/A-3b", () => {

        it("adds an sRGB output intent", async () => {
            const document = await load(await finishPdf(await printed(), { pdfa: "PDF/A-3b", date: DATE }));

            const intents = document.catalog.lookup(PDFName.of("OutputIntents"), PDFArray);
            expect(intents.size()).toBe(1);
            const intent = intents.lookup(0, PDFDict);
            expect(intent.get(PDFName.of("Type"))).toBe(PDFName.of("OutputIntent"));
            expect(intent.get(PDFName.of("S"))).toBe(PDFName.of("GTS_PDFA1"));
            expect(text(intent, "OutputConditionIdentifier")).toBe("sRGB IEC61966-2.1");
            const profile = intent.lookup(PDFName.of("DestOutputProfile"), PDFRawStream);
            expect(profile.dict.lookup(PDFName.of("N"), PDFNumber).asNumber()).toBe(3);
            expect(Buffer.from(decodePDFRawStream(profile).decode()).equals(srgbProfile())).toBe(true);
        });

        it("writes an uncompressed XMP packet that names PDF/A-3b and carries the caller's descriptions", async () => {
            const fragment = `<rdf:Description rdf:about="" xmlns:fx="urn:fx#"><fx:Version>1.0</fx:Version></rdf:Description>`;

            const document = await load(await finishPdf(await printed(), { pdfa: "PDF/A-3b", xmp: fragment, title: "Invoice RE-1", date: DATE }));

            const found = metadata(document);
            expect(found?.dict.get(PDFName.of("Type"))).toBe(PDFName.of("Metadata"));
            expect(found?.dict.get(PDFName.of("Subtype"))).toBe(PDFName.of("XML"));
            expect(found?.dict.has(PDFName.of("Filter"))).toBe(false);
            expect(found?.xmp).toContain("<pdfaid:part>3</pdfaid:part>");
            expect(found?.xmp).toContain("<pdfaid:conformance>B</pdfaid:conformance>");
            expect(found?.xmp).toContain(`<rdf:li xml:lang="x-default">Invoice RE-1</rdf:li>`);
            expect(found?.xmp).toContain(fragment);
        });

        it("rewrites the info dictionary so it agrees with the XMP", async () => {
            const document = await load(await finishPdf(await printed(), { pdfa: "PDF/A-3b", title: "Rechnung Müller", date: DATE }));

            const dictionary = info(document);
            expect(text(dictionary, "Title")).toBe("Rechnung Müller");
            expect(text(dictionary, "Producer")).toBe(PRODUCER);
            expect(text(dictionary, "CreationDate")).toBe("D:20261207084653+00'00'");
            expect(text(dictionary, "ModDate")).toBe("D:20261207084653+00'00'");
            // Chromium's creator has no counterpart in the packet, so it goes.
            expect(dictionary.has(PDFName.of("Creator"))).toBe(false);
            const xmp = metadata(document)?.xmp ?? "";
            expect(xmp).toContain(`<pdf:Producer>${PRODUCER}</pdf:Producer>`);
            expect(xmp).toContain("<xmp:CreateDate>2026-12-07T08:46:53+00:00</xmp:CreateDate>");
            expect(xmp).toContain("<xmp:ModifyDate>2026-12-07T08:46:53+00:00</xmp:ModifyDate>");
        });

        it("names the document \"Document\" without a title", async () => {
            const document = await load(await finishPdf(await printed(), { pdfa: "PDF/A-3b", date: DATE }));

            expect(text(info(document), "Title")).toBe("Document");
        });

        it("gives the file an identifier and a PDF 1.7 header", async () => {
            const bytes = await finishPdf(await printed(), { pdfa: "PDF/A-3b", date: DATE });

            expect(bytes.subarray(0, 8).toString("latin1")).toBe("%PDF-1.7");
            const id = (await load(bytes)).context.trailerInfo.ID;
            expect(id).toBeInstanceOf(PDFArray);
            const ids = id as PDFArray;
            expect(ids.size()).toBe(2);
            expect(ids.get(0)).toBeInstanceOf(PDFHexString);
            expect((ids.get(0) as PDFHexString).asString()).toMatch(/^[0-9a-f]{32}$/);
        });

        it("keeps the permanent part of an identifier the file already has", async () => {
            const bytes = await finishPdf(await printed({ id: "00112233445566778899aabbccddeeff" }), { pdfa: "PDF/A-3b", date: DATE });

            const ids = (await load(bytes)).context.trailerInfo.ID as PDFArray;
            expect((ids.get(0) as PDFHexString).asString()).toBe("00112233445566778899aabbccddeeff");
            expect((ids.get(1) as PDFHexString).asString()).not.toBe("00112233445566778899aabbccddeeff");
        });

        it("keeps the pages", async () => {
            const document = await load(await finishPdf(await printed({ pages: 3 }), { pdfa: "PDF/A-3b", date: DATE }));

            expect(document.getPageCount()).toBe(3);
            expect(document.getPage(2).getSize()).toEqual({ width: 595, height: 842 });
        });

        it("refuses a document with a font that is not embedded", async () => {
            const document = await PDFDocument.create();
            const font = await document.embedFont(StandardFonts.Helvetica);
            document.addPage([595, 842]).drawText("Letterhead", { font, x: 20, y: 800 });
            const pdf = Buffer.from(await document.save());

            await expect(finishPdf(pdf, { pdfa: "PDF/A-3b", date: DATE }))
                .rejects.toThrow(/cannot be made PDF\/A-3b: the font "Helvetica" is not embedded/);
        });
    });

    describe("attachments", () => {

        it("embeds a file with its mime type, size, date, description and relationship", async () => {
            const document = await load(await finishPdf(await printed(), { pdfa: "PDF/A-3b", attachments: [xml], date: DATE }));

            const [entry] = embeddedFiles(document);
            expect(entry?.[0]).toBe("factur-x.xml");
            const spec = entry?.[1] as PDFDict;
            expect(spec.get(PDFName.of("Type"))).toBe(PDFName.of("Filespec"));
            expect(text(spec, "F")).toBe("factur-x.xml");
            expect(text(spec, "UF")).toBe("factur-x.xml");
            expect(text(spec, "Desc")).toBe("Factur-X invoice");
            expect(spec.get(PDFName.of("AFRelationship"))).toBe(PDFName.of("Alternative"));
            const file = spec.lookup(PDFName.of("EF"), PDFDict).lookup(PDFName.of("F"), PDFRawStream);
            expect(file.dict.get(PDFName.of("Type"))).toBe(PDFName.of("EmbeddedFile"));
            expect(file.dict.get(PDFName.of("Subtype"))).toBe(PDFName.of("text/xml"));
            const params = file.dict.lookup(PDFName.of("Params"), PDFDict);
            expect(params.lookup(PDFName.of("Size"), PDFNumber).asNumber()).toBe(xml.data.length);
            expect(text(params, "ModDate")).toBe("D:20261207084653Z");
            expect(Buffer.from(decodePDFRawStream(file).decode()).equals(xml.data)).toBe(true);
        });

        it("lists every file specification in the catalog's /AF array", async () => {
            const csv: IPdfAttachment = { filename: "positions.csv", data: Buffer.from("a;b"), mimeType: "text/csv", relationship: "Supplement" };

            const document = await load(await finishPdf(await printed(), { pdfa: "PDF/A-3b", attachments: [xml, csv], date: DATE }));

            const af = document.catalog.lookup(PDFName.of("AF"), PDFArray);
            const specs = embeddedFiles(document).map(([, spec]) => spec);
            expect(af.size()).toBe(2);
            for (let index = 0; index < af.size(); index += 1) {
                expect(af.get(index)).toBeInstanceOf(PDFRef);
                expect(specs).toContain(af.lookup(index, PDFDict));
            }
        });

        it("sorts the names of the name tree", async () => {
            const a: IPdfAttachment = { ...xml, filename: "b.xml" };
            const b: IPdfAttachment = { ...xml, filename: "a.xml" };

            const document = await load(await finishPdf(await printed(), { attachments: [a, b], date: DATE }));

            expect(embeddedFiles(document).map(([name]) => name)).toEqual(["a.xml", "b.xml"]);
        });

        it("takes the given modification date of a file", async () => {
            const document = await load(await finishPdf(await printed(), {
                attachments: [{ ...xml, modDate: new Date("2026-01-02T03:04:05Z") }],
                date: DATE,
            }));

            const spec = embeddedFiles(document)[0]?.[1] as PDFDict;
            const params = spec.lookup(PDFName.of("EF"), PDFDict).lookup(PDFName.of("F"), PDFRawStream).dict.lookup(PDFName.of("Params"), PDFDict);
            expect(text(params, "ModDate")).toBe("D:20260102030405Z");
        });

        it("embeds files without PDF/A and leaves the rest of the document as it was", async () => {
            const document = await load(await finishPdf(await printed(), { attachments: [xml], date: DATE }));

            expect(embeddedFiles(document).map(([name]) => name)).toEqual(["factur-x.xml"]);
            expect(document.catalog.has(PDFName.of("OutputIntents"))).toBe(false);
            expect(document.catalog.has(PDFName.of("Metadata"))).toBe(false);
            expect(text(info(document), "Producer")).toBe("Skia/PDF m152");
            expect(text(info(document), "Creator")).toBe("HeadlessChrome/152.0.0.0");
        });
    });

    describe("XMP without PDF/A", () => {

        it("writes the packet without a PDF/A identification or an output intent", async () => {
            const fragment = `<rdf:Description rdf:about="" xmlns:my="urn:my#"><my:Kind>offer</my:Kind></rdf:Description>`;

            const document = await load(await finishPdf(await printed(), { xmp: fragment, title: "Offer", date: DATE }));

            const xmp = metadata(document)?.xmp ?? "";
            expect(xmp).toContain(fragment);
            expect(xmp).not.toContain("pdfaid");
            expect(document.catalog.has(PDFName.of("OutputIntents"))).toBe(false);
            expect(text(info(document), "Title")).toBe("Offer");
        });
    });
});
