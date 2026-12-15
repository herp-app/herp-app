import { createHash } from "node:crypto";
import type { PDFObject } from "pdf-lib";
import { AFRelationship, PDFArray, PDFDict, PDFDocument, PDFHeader, PDFHexString, PDFName, PDFRef, PDFString } from "pdf-lib";
import type { IPdfAttachment } from "./attachments.js";
import type { IPdfAIdentification } from "./xmp.js";
import { SRGB_PROFILE_NAME, srgbProfile } from "./iccProfile.js";
import { pdfDate, xmpPacket } from "./xmp.js";

/**
 * @file The last step of a document, after the letterhead: PDF/A, embedded
 * files and XMP metadata, all with pdf-lib.
 *
 * Why pdf-lib and not Gotenberg: Gotenberg 8.37 converts to PDF/A with
 * LibreOffice, which imports the PDF and prints it again. That loses what
 * Chromium drew (transparency of gradients and SVG shapes, the fonts' text
 * layer) and makes the file about 2.5 times bigger. Its embeds route (qpdf)
 * and its Factur-X route cannot insert a caller's own XMP descriptions, and
 * the Factur-X route would put invoice knowledge into this app. Chromium's
 * output already embeds every font, so all it lacks for PDF/A-3b is at
 * document level: an output intent, XMP metadata, an info dictionary that
 * agrees with it and a file identifier. Those are added here, the pages stay
 * byte for byte what Chromium printed. It needs no second call to Gotenberg,
 * so an own Gotenberg of any 8.x version works too.
 *
 * Transparency stays as it is: PDF/A-2 and -3 allow it, and the sRGB output
 * intent is the blending colour space PDF/A asks for. A stationery pdf someone
 * uploaded is the one part Chromium did not print: a font it does not embed
 * fails the document here with its name; other faults (CMYK colours without a
 * CMYK output intent, for example) are only found by a validator such as
 * veraPDF (scripts/check-pdfa.sh).
 *
 * pdf-lib rewrites the info dictionary on load unless told not to, so it is
 * loaded with updateMetadata off and the dictionary is written here with the
 * same title, producer and dates as the XMP packet.
 */

/** The PDF/A levels the app writes, with their identification in XMP. A new level is a new line here
 *  (PDF/A-2b would also have to refuse attachments that are no PDF/A themselves). */
export const PDFA_LEVELS = {
    "PDF/A-3b": { part: 3, conformance: "B" },
} as const satisfies Record<string, IPdfAIdentification>;

export type PdfALevel = keyof typeof PDFA_LEVELS;

export function isPdfALevel(value: unknown): value is PdfALevel {
    return typeof value === "string" && Object.hasOwn(PDFA_LEVELS, value);
}

/** The producer in the info dictionary and in XMP: this app made the final file. */
export const PRODUCER = "pdf.herp.app";

const DEFAULT_TITLE = "Document";

/** What a document gets after it is printed. Nothing of it means the document stays as it is. */
export interface IPdfOutput {
    pdfa?: PdfALevel;
    /** Embedded files, listed in the catalog's /AF array with their relationship. */
    attachments?: IPdfAttachment[];
    /** The caller's rdf:Description elements, already checked (see checkXmpFragment). */
    xmp?: string;
    /** dc:title and /Title; "Document" when absent. */
    title?: string;
    /** When the document is made; now when absent. */
    date?: Date;
}

/** The document with what `output` asks for. Without PDF/A, attachments and XMP it is the same buffer. */
export async function finishPdf(pdf: Buffer, output: IPdfOutput): Promise<Buffer> {
    const attachments = output.attachments ?? [];
    if (!output.pdfa && attachments.length === 0 && output.xmp === undefined) return pdf;

    // Whole seconds: XMP and the info dictionary both write seconds, and PDF/A wants them equal.
    const date = new Date(Math.floor((output.date ?? new Date()).getTime() / 1000) * 1000);
    const document = await PDFDocument.load(pdf, { updateMetadata: false });
    // The file uses PDF 1.5+ features once pdf-lib saves it (object streams), PDF/A-3 is based on 1.7.
    document.context.header = PDFHeader.forVersion(1, 7);

    if (output.pdfa) {
        const fonts = fontsNotEmbedded(document);
        if (fonts.length > 0) {
            throw new Error(`The document cannot be made ${output.pdfa}: `
                + `${fonts.map((name) => `the font "${name}" is not embedded`).join("; ")}. `
                + "Chromium embeds its fonts, so it is the stationery pdf: export it with all fonts embedded");
        }
        addOutputIntent(document);
        setFileIdentifier(document, pdf, date);
    }
    if (output.pdfa || output.xmp !== undefined) {
        writeMetadata(document, {
            ...(output.pdfa ? { pdfa: PDFA_LEVELS[output.pdfa] } : {}),
            title: output.title ?? DEFAULT_TITLE,
            producer: PRODUCER,
            date,
            ...(output.xmp !== undefined ? { fragment: output.xmp } : {}),
        });
    }
    // The name tree of embedded files must be sorted by name; pdf-lib adds them in the order attached.
    for (const attachment of [...attachments].sort(byFilename)) {
        await document.attach(attachment.data, attachment.filename, {
            mimeType: attachment.mimeType,
            ...(attachment.description !== undefined ? { description: attachment.description } : {}),
            modificationDate: attachment.modDate ?? date,
            afRelationship: AFRelationship[attachment.relationship],
        });
    }
    return Buffer.from(await document.save());
}


/** Byte order of the (ASCII) filenames, the order a name tree wants. */
function byFilename(a: IPdfAttachment, b: IPdfAttachment): number {
    if (a.filename === b.filename) return 0;
    return a.filename < b.filename ? -1 : 1;
}

/** The names of the fonts that are only referenced, not embedded. Type 0 fonts are checked
 *  through their descendant font, Type 3 fonts draw their glyphs themselves. */
function fontsNotEmbedded(document: PDFDocument): string[] {
    const names = new Set<string>();
    for (const [, object] of document.context.enumerateIndirectObjects()) {
        if (!(object instanceof PDFDict) || object.get(PDFName.of("Type")) !== PDFName.of("Font")) continue;
        const subtype = object.get(PDFName.of("Subtype"));
        if (subtype === PDFName.of("Type0") || subtype === PDFName.of("Type3")) continue;
        const descriptor = object.lookupMaybe(PDFName.of("FontDescriptor"), PDFDict);
        const embedded = ["FontFile", "FontFile2", "FontFile3"].some((key) => descriptor?.has(PDFName.of(key)));
        if (!embedded) {
            const base = object.get(PDFName.of("BaseFont"));
            names.add(base instanceof PDFName ? base.decodeText() : "unnamed");
        }
    }
    return [...names];
}

/** An indirect object of the catalog or the trailer replaced in place, so the old one is not left behind. */
function replace(document: PDFDocument, current: PDFObject | undefined, next: PDFObject): PDFRef {
    if (current instanceof PDFRef) {
        document.context.assign(current, next);
        return current;
    }
    return document.context.register(next);
}

/** The sRGB output intent: PDF/A allows Chromium's DeviceRGB colours only with an RGB output intent. */
function addOutputIntent(document: PDFDocument): void {
    const { context } = document;
    const profile = context.register(context.flateStream(srgbProfile(), { N: 3 }));
    const intent = context.obj({
        Type: "OutputIntent",
        S: "GTS_PDFA1",
        OutputConditionIdentifier: PDFString.of(SRGB_PROFILE_NAME),
        Info: PDFString.of(SRGB_PROFILE_NAME),
        RegistryName: PDFString.of("http://www.color.org"),
        DestOutputProfile: profile,
    });
    document.catalog.set(PDFName.of("OutputIntents"), context.obj([intent]));
}

/** The trailer's /ID: the first part is permanent and kept when the file has one, the second marks this version. */
function setFileIdentifier(document: PDFDocument, pdf: Buffer, date: Date): void {
    const { context } = document;
    const version = PDFHexString.of(createHash("md5").update(pdf).update(date.toISOString()).digest("hex"));
    const current = context.trailerInfo.ID;
    const first = current instanceof PDFArray ? current.get(0) : undefined;
    const permanent = first instanceof PDFHexString || first instanceof PDFString ? first : version;
    context.trailerInfo.ID = context.obj([permanent, version]);
}

/** The XMP packet as the catalog's metadata stream (uncompressed, as PDF/A wants it) and an info
 *  dictionary with exactly the entries the packet has: title, producer and the two dates. */
function writeMetadata(document: PDFDocument, packet: Parameters<typeof xmpPacket>[0]): void {
    const { context } = document;
    const stream = context.stream(Buffer.from(xmpPacket(packet), "utf8"), { Type: "Metadata", Subtype: "XML" });
    document.catalog.set(PDFName.of("Metadata"), replace(document, document.catalog.get(PDFName.of("Metadata")), stream));

    const info = context.obj({});
    info.set(PDFName.of("Title"), PDFHexString.fromText(packet.title));
    info.set(PDFName.of("Producer"), PDFString.of(packet.producer));
    info.set(PDFName.of("CreationDate"), PDFString.of(pdfDate(packet.date)));
    info.set(PDFName.of("ModDate"), PDFString.of(pdfDate(packet.date)));
    context.trailerInfo.Info = replace(document, context.trailerInfo.Info, info);
}
