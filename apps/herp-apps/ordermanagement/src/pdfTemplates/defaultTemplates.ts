import orderConfirmation from "./orderConfirmation.json" with { type: "json" };
import quote from "./quote.json" with { type: "json" };

/**
 * @file The default PDF templates this app brings for the pdf app: the order confirmation (also the
 * overview of an order for the customer) and the quote of an inquiry. The documents are the JSON
 * block model of the pdf app (page, styles, blocks, css) and live next to this file as JSON, so
 * they read and diff like the templates an admin edits. They print on plain paper: an installation
 * adds its stationery in the template record.
 *
 * Both read the record the workflow fetched (populate level 2) and the output of this app's
 * documentTotals node as the source `totals`: the positions with the prices they show, and the
 * totals with the taxes. The task "Create default PDF templates" stores them (createDefaultTemplates.ts).
 */

/** A template document as the pdf app stores it: its blocks and the rest of the block model. */
export type IPdfTemplateDocument = { blocks: Array<unknown> } & Record<string, unknown>;

/** One template the task creates. */
export interface IDefaultTemplate {
    /** The key a workflow selects the template by (field templateKey of the pdf app). */
    key: string;
    name: string;
    description: string;
    /** Created only when the feature Inquiries of this app is installed. */
    needsInquiries: boolean;
    document: IPdfTemplateDocument;
}

export const DEFAULT_TEMPLATES: ReadonlyArray<IDefaultTemplate> = [
    {
        key: "orderConfirmation",
        name: "Order confirmation",
        description: "The overview of an order for the customer: order data, customer and addresses, the positions with their images and prices, totals and taxes. Hand it the order (fetched with populate level 2) and the output of the node documentTotals as the source totals.",
        needsInquiries: false,
        document: orderConfirmation,
    },
    {
        key: "quote",
        name: "Quote",
        description: "The quote of an inquiry: inquiry data, customer, the positions with their images and prices, totals and taxes. Hand it the inquiry (fetched with populate level 2) and the output of the node documentTotals as the source totals.",
        needsInquiries: true,
        document: quote,
    },
];
