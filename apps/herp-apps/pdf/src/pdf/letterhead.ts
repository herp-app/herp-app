import { PDFDocument } from "pdf-lib";

/**
 * Lays stationery UNDER the rendered pages. Letterheads stay what they are —
 * PDFs someone made with the tool of their choice and uploaded as an asset —
 * instead of becoming something a designer has to rebuild.
 *
 * Page 1 and the following pages are separate slots because letterheads
 * differ: the first page carries the logo block and the address window, the
 * others usually only a footer. Whether the content clears those zones is the
 * template's job (`page.margin`, `page.firstPage.marginTop`).
 */

export interface ILetterhead {
    /** Stationery pdf for page 1. */
    first?: Buffer;
    /** Stationery pdf for page 2ff; the first one is reused when absent. */
    following?: Buffer;
}

/**
 * Returns the document drawn on top of the letterhead. Nothing to lay under
 * means the document comes back untouched — a template without stationery
 * must not pay for a re-save.
 *
 * The pages are rebuilt rather than patched: pdf-lib appends draw calls, so
 * anything drawn into an existing page lands ON TOP of its content and the
 * stationery would cover the text. So each output page gets the stationery
 * first and the rendered page over it.
 *
 * Every page keeps ITS OWN size and the stationery is scaled to it — the
 * rendered page is authoritative. A letterhead exported at a slightly
 * different box would otherwise shift the whole sheet by millimetres.
 */
export async function applyLetterhead(document: Buffer, letterhead: ILetterhead): Promise<Buffer> {
    const firstSource = letterhead.first ?? letterhead.following;
    const followingSource = letterhead.following ?? letterhead.first;
    if (!firstSource && !followingSource) return document;

    const rendered = await PDFDocument.load(document);
    const out = await PDFDocument.create();

    // Embedded once per distinct stationery, not per page: a 30-page document
    // would otherwise carry 30 copies of the same letterhead.
    const first = firstSource ? await embedFirstPage(out, firstSource) : undefined;
    const following = followingSource === firstSource
        ? first
        : (followingSource ? await embedFirstPage(out, followingSource) : undefined);

    const pages = await out.embedPdf(rendered, rendered.getPageIndices());
    for (const [index, page] of pages.entries()) {
        const target = out.addPage([page.width, page.height]);
        const stationery = index === 0 ? first : following;
        if (stationery) {
            target.drawPage(stationery, { x: 0, y: 0, width: page.width, height: page.height });
        }
        target.drawPage(page, { x: 0, y: 0, width: page.width, height: page.height });
    }

    return Buffer.from(await out.save());
}


/** Embeds page 1 of a stationery pdf into `target`. */
async function embedFirstPage(target: PDFDocument, source: Buffer) {
    const document = await PDFDocument.load(source);
    // Checked here, not by catching the embed: pdf-lib defers the actual
    // embedding to save(), so its "Can't embed page with missing Contents"
    // would surface far from the letterhead it is about — and that message
    // names neither the file nor what to do about it. An empty or content-
    // less first page is the one failure an author can fix (wrong upload).
    const [first] = document.getPages();
    if (!first || first.node.Contents() === undefined) {
        throw new Error("The letterhead pdf has no usable first page");
    }
    const [page] = await target.embedPdf(document, [0]);
    if (!page) throw new Error("The letterhead pdf has no usable first page");
    return page;
}
