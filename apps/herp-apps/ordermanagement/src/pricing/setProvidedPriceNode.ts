import type { IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { IResolvePriceHost } from "./resolvePriceNode.js";
import { setProvidedPrice } from "./providedPrices.js";
import type { ProvidedPrice } from "./types.js";

/**
 * @file The workflow node "Set provided price" (`workflow/app/ordermanagement.herp.app/nodes/
 * setProvidedPrice`): sets one entry in the provided prices of a record, or removes it, and answers
 * the new list. A provider's workflow fetches the record, makes its entry, runs this node and
 * updates the record with `providedPrices` only, and only when `changed` is true. So it writes just
 * its own entry and its write does not start the next run.
 */

const BUNDLE = "Bundle.6179165c20b32aa362bfba11";
export const NODE_NAME = "setProvidedPrice";

export interface ISetProvidedPriceInputs {
    /** The record's `providedPrices` as the workflow fetched them. */
    providedPrices?: unknown;
    /** The entry: provider (the app's hid) and key name it, the rest is what the provider sets. */
    entry?: unknown;
    /** Remove the entry of this provider and key instead of setting it. */
    remove?: unknown;
}

export interface ISetProvidedPriceOutputs extends Record<string, unknown> {
    providedPrices: Array<ProvidedPrice>;
    changed: boolean;
}

// Same hid scheme as the core's node fields: the designer renders node contracts through <Form>,
// whose widgets dereference `_hid`.
const field = (name: string, fieldType: string, label: string, optional = false, description?: string): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional, ...(description ? { description } : {}),
});

/** Registers the node "Set provided price". Pure: it reads nothing and writes nothing itself. */
export function registerSetProvidedPriceNode(host: IResolvePriceHost): HerpAppNode<ISetProvidedPriceInputs, ISetProvidedPriceOutputs> {
    const node = host.node<ISetProvidedPriceInputs, ISetProvidedPriceOutputs, Record<string, unknown>>({
        name: NODE_NAME,
        label: "Set provided price",
        description: "Sets the entry of a provider and key in the provided prices of a record, or removes it, and answers the new list. "
            + "The entry keeps its item id. Write the list back only when changed is true.",
        icon: "price_change",
        inputs: {
            providedPrices: field("providedPrices", "unknown", "Provided prices", true, "The record's providedPrices as fetched; empty for a record without any."),
            entry: field("entry", "unknown", "Entry", false, "provider (the app hid), key, label, tiers, mode, basis, providerRef, inputHash, calculatedAt, messages, customers."),
            remove: field("remove", "boolean", "Remove the entry", true),
        },
        outputs: {
            providedPrices: field("providedPrices", "unknown", "Provided prices"),
            changed: field("changed", "boolean", "Changed"),
        },
    });

    node.onExecute(async ({ inputs }) => {
        const remove = inputs.remove === true || inputs.remove === "true";
        try {
            const { providedPrices, changed } = setProvidedPrice(inputs.providedPrices, inputs.entry, remove);
            return { outputs: { providedPrices, changed } };
        } catch (error) {
            throw new Error(`Node "${NODE_NAME}": ${error instanceof Error ? error.message : String(error)}`);
        }
    });

    return node;
}
