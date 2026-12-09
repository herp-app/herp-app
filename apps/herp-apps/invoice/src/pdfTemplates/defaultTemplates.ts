import invoice from "./invoice.json" with { type: "json" };
import { INVOICE_GERMAN } from "./invoiceGerman.js";
import { translateDocument } from "./translateDocument.js";

/**
 * @file The default PDF templates this app brings for the pdf app: the invoice, in English and in
 * German. The German one is derived from invoice.json with the texts of invoiceGerman.ts, so both
 * share one layout, and it prints German dates and numbers (locale de-DE). One template prints
 * every type (invoice, credit note, corrected, prepayment and partial invoice); its title follows
 * the type. The document is the JSON block model of the pdf app (page, styles, blocks, css) and
 * lives next to this file as JSON, so it reads and diffs like the templates an admin edits. It prints
 * on plain paper: an installation adds its stationery in the template record.
 *
 * It reads two sources: the invoice the workflow fetched, whose document states everything the
 * invoice prints (the seller frozen into it when the invoice is issued), and the output of this app's
 * node paymentQr as the source `payment`, whose text is drawn as the GiroCode. Its editable slots
 * are the intro and the closing text, which the e-invoice does not carry.
 *
 * The block model has no condition, so the template leaves things out in these ways:
 *   - A text line of a label and a value (`"Customer no.: "` and the number) prints nothing when
 *     the value is empty.
 *   - In a table cell, `labels` turns a value into a word: the title by type, the country of the
 *     buyer (none for DE), and `{ "Art. no. ": "" }` hides a label whose value is empty.
 *   - The title and the address window are tables over one row: `{{context(record:/;;hids)}}` reads
 *     the invoice's own hid as a list of one, and their cells read the record.
 *   - The template's css hides what is empty: total rows without a value, the positions total and
 *     the charges table without charges, the amount due when it equals the total, the GiroCode
 *     column without a code.
 * The tasks "Create default PDF template" and "Create German PDF template" store them
 * (createDefaultTemplates.ts). Both use the key `invoice`, so the workflow prints either.
 */

/** A template document as the pdf app stores it: its blocks and the rest of the block model. */
export type IPdfTemplateDocument = { blocks: Array<unknown> } & Record<string, unknown>;

/** One template the task creates. */
export interface IDefaultTemplate {
    /** The key a workflow selects the template by (field templateKey of the pdf app). */
    key: string;
    name: string;
    description: string;
    document: IPdfTemplateDocument;
    /** What the key of a new version starts with when `key` is taken; the app version is added to
     *  it (`invoiceDe` gives `invoiceDeV010`). Without it the key itself. */
    versionKeyBase?: string;
}

const INVOICE_DESCRIPTION = "invoice for the buyer, also for a credit note, a corrected, a prepayment and a partial invoice: seller and buyer, "
    + "number, dates and references, the positions, charges and allowances, the totals with the VAT per category and rate and the "
    + "exemption notes, payment terms with cash discount and due date, the seller's legal data, contact and bank with a GiroCode. "
    + "Hand it the invoice with its document and the output of the node paymentQr as the source payment.";

export const DEFAULT_TEMPLATES: ReadonlyArray<IDefaultTemplate> = [
    {
        key: "invoice",
        name: "Invoice",
        description: `The ${INVOICE_DESCRIPTION}`,
        document: invoice,
    },
];

/** The same templates with German texts, German dates and numbers. */
export const GERMAN_TEMPLATES: ReadonlyArray<IDefaultTemplate> = [
    {
        key: "invoice",
        name: "Invoice (German)",
        description: `The German ${INVOICE_DESCRIPTION}`,
        document: translateDocument(invoice, INVOICE_GERMAN, "de-DE"),
        versionKeyBase: "invoiceDe",
    },
];
