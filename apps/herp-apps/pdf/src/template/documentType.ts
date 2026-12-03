import { blockTypes, defineDocumentType } from "herp-blocks";

/**
 * @file The document type of a PDF template: the blocks the PDF renderer draws
 * and what it can do. The renderer map in render.ts is compiled against it, so
 * a block listed here fails the build until it is drawn there. The validation
 * of a template reads it too.
 */

const { text, address, table, totals, image, qrCode, spacer, columns } = blockTypes;

export const pdfDocument = defineDocumentType()({
    _hid: "BlockDocumentType.6b10473ec661ab965b32baf9",
    // The app's name from manifest.yml is the namespace.
    name: "pdf.herp.app/document",
    label: "PDF document",
    // A template carries its own css, so class names work. An image is never drawn round.
    capabilities: ["stylesheet"],
    blocks: { text, address, table, totals, image, qrCode, spacer, columns },
});
