import type { IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { IResolvePriceHost } from "./resolvePriceNode.js";
import { taxSchemeOf } from "./tax.js";
import type { TaxScheme } from "./types.js";

const BUNDLE = "Bundle.6179165c20b32aa362bfba11";
export const NODE_NAME = "deriveTaxScheme";

export interface IDeriveTaxSchemeInputs {
    country?: unknown;
    type?: unknown;
    vatId?: unknown;
    /** The scheme the customer has now, so the workflow writes only on a change. */
    current?: unknown;
}

export interface IDeriveTaxSchemeOutputs extends Record<string, unknown> {
    taxScheme: TaxScheme;
    changed: boolean;
}

// Same hid scheme as the core's node fields: the designer renders node contracts through <Form>,
// whose widgets dereference `_hid`.
const field = (name: string, fieldType: string, label: string, optional = false): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional,
});

/**
 * Workflow node "deriveTaxScheme": the customer's tax scheme from the billing address country,
 * the customer type and the VAT id — the same rule the price resolution applies to an inquiry
 * with an unsaved customer (`taxSchemeOf`). Pure: the workflow's fetch node loaded the customer,
 * its update node writes the scheme, and only when `changed` says so, so that write cannot start
 * the workflow into a loop.
 */
export function registerDeriveTaxSchemeNode(host: IResolvePriceHost): HerpAppNode<IDeriveTaxSchemeInputs, IDeriveTaxSchemeOutputs> {
    const node = host.node<IDeriveTaxSchemeInputs, IDeriveTaxSchemeOutputs, Record<string, unknown>>({
        name: NODE_NAME,
        label: "Derive tax scheme",
        description: "A customer's tax scheme from the billing address country, the customer type and the VAT id: "
            + "Germany or no country -> domestic, EU business with VAT id -> reverse charge, other EU -> consumer, else third country",
        icon: "public",
        inputs: {
            country: field("country", "string", "Country (ISO code)", true),
            type: field("type", "string", "Customer type (business | private)", true),
            vatId: field("vatId", "string", "VAT id", true),
            current: field("current", "string", "Current scheme", true),
        },
        outputs: {
            taxScheme: field("taxScheme", "string", "Tax scheme"),
            changed: field("changed", "boolean", "Differs from the current scheme"),
        },
    });

    node.onExecute(async ({ inputs }) => {
        const taxScheme = taxSchemeOf(inputs);
        return { outputs: { taxScheme, changed: inputs.current !== taxScheme } };
    });

    return node;
}
