import type { IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { IResolvePriceHost } from "../pricing/resolvePriceNode.js";
import type { IDocumentTotals, IPositionForTotals } from "./documentTotals.js";
import { documentTotals, priceModeOf } from "./documentTotals.js";

const BUNDLE = "Bundle.6179165c20b32aa362bfba11";
export const NODE_NAME = "documentTotals";

export interface IDocumentTotalsInputs {
    positions?: unknown;
    /** A customer record, or an inquiry's customer block — decides gross or net display. */
    customer?: unknown;
}

export interface IDocumentTotalsOutputs extends Record<string, unknown>, Omit<IDocumentTotals, "warnings"> {
    warnings: Array<string>;
}

// Same hid scheme as the core's node fields: the designer renders node contracts through <Form>,
// whose widgets dereference `_hid`.
const field = (name: string, fieldType: string, label: string, optional = false): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional,
});

/**
 * Workflow node "documentTotals": the net, per-rate tax and gross totals of a document's positions.
 *
 * Pure: the positions come in (the workflow's fetch node loaded them with the job's permissions),
 * the totals go out, and the workflow's update node writes them into the document header — so the
 * header carries the identity of whoever triggered it, and a document template only prints.
 */
export function registerDocumentTotalsNode(host: IResolvePriceHost): HerpAppNode<IDocumentTotalsInputs, IDocumentTotalsOutputs> {
    const node = host.node<IDocumentTotalsInputs, IDocumentTotalsOutputs, Record<string, unknown>>({
        name: NODE_NAME,
        label: "Document totals",
        description: "Net, tax per rate and gross totals of a document's positions (primary and optional ones), "
            + "and the prices each position shows: gross for private customers, net for businesses",
        icon: "functions",
        inputs: {
            positions: field("positions", "unknown", "Positions"),
            customer: field("customer", "unknown", "Customer", true),
        },
        outputs: {
            priceMode: field("priceMode", "string", "Price mode (gross | net)"),
            positions: field("positions", "unknown", "Positions with display prices"),
            netTotal: field("netTotal", "unknown", "Net total"),
            taxTotals: field("taxTotals", "unknown", "Tax per rate"),
            grossTotal: field("grossTotal", "unknown", "Gross total"),
            counted: field("counted", "number", "Positions counted"),
            warnings: field("warnings", "unknown", "Warnings", true),
        },
    });

    node.onExecute(async ({ inputs }) => {
        const raw = inputs.positions;
        // Unpopulated positions are hids — summing those would yield a silent zero. The workflow
        // has to fetch with the positions populated, and it is told so.
        if (!Array.isArray(raw)) {
            throw new Error(`Node "${NODE_NAME}": input "positions" must be a list of position records`);
        }
        if (raw.some((entry) => typeof entry === "string")) {
            throw new Error(`Node "${NODE_NAME}": the positions are not populated — fetch the document with populate level 1 or more`);
        }
        const positions = raw.filter((entry): entry is IPositionForTotals => entry !== null && typeof entry === "object");
        const totals = documentTotals(positions, priceModeOf(inputs.customer));
        for (const warning of totals.warnings) {
            console.warn(`[${NODE_NAME}] ${warning}`);
        }
        return { outputs: { ...totals } };
    });

    return node;
}
