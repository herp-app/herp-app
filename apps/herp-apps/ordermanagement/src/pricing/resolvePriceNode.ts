import type { IAppNodeConfiguration, IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import { loadContext, type PricingClient } from "./loadContext.js";
import type { ProviderRanking } from "./providedPrices.js";
import { resolvePrice } from "./resolve.js";
import type { PriceDocument, ResolveRequest, ResolveResult, TaxDocument } from "./types.js";

/**
 * @file The workflow node "Resolve price" and the one resolution it shares with the widget's dry
 * run: load the context with the ranking of the installed price providers, resolve, labelize the
 * warnings.
 */

const BUNDLE = "Bundle.6179165c20b32aa362bfba11";
export const NODE_NAME = "resolvePrice";

export interface IResolvePriceInputs {
    positionHid: string;
    force?: boolean;
}

export interface IResolvePriceOutputs extends Record<string, unknown> {
    changed: boolean;
    price: PriceDocument | null;
    tax: TaxDocument | null;
    unitPrice: number | null;
    totalPrice: number | null;
    reason?: string;
    warnings: Array<string>;
}

/** The slice of the app the node needs (mockable in specs). */
export interface IResolvePriceHost {
    node<TInputs, TOutputs extends Record<string, unknown>, TConfig>(configuration: IAppNodeConfiguration): HerpAppNode<TInputs, TOutputs, TConfig>;
}

// Same hid scheme as the core's node fields: the designer renders node contracts through <Form>,
// whose widgets dereference `_hid`.
const field = (name: string, fieldType: string, label: string, optional = false): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional,
});

/** Where the resolution learns the installed price providers and their order (providerDirectory.ts). */
export interface ProviderRankingSource {
    ranking(): Promise<ProviderRanking | undefined>;
}

/** One resolution, shared by the node and the dry-run route. */
export async function resolveForRequest(client: PricingClient, request: ResolveRequest, now = new Date(), providers?: ProviderRankingSource): Promise<ResolveResult & { warnings: Array<string> }> {
    const context = await loadContext(client, request, now, await providers?.ranking());
    const result = resolvePrice(context, request.choice, request.force === true);
    // Warnings name records (tax class, source) by hid; users read labels.
    const warnings = await Promise.all((context.warnings ?? []).map((warning) => client.labelize(warning)));
    return { ...result, warnings };
}

/**
 * Workflow node "resolvePrice": loads the position with its tables, rules and tax rows, resolves
 * the frozen price and answers what the workflow should write. It never writes itself — the
 * workflow's update node does, so the change carries the workflow's identity.
 */
export function registerResolvePriceNode(host: IResolvePriceHost, client: PricingClient, providers?: ProviderRankingSource): HerpAppNode<IResolvePriceInputs, IResolvePriceOutputs> {
    const node = host.node<IResolvePriceInputs, IResolvePriceOutputs, Record<string, unknown>>({
        name: NODE_NAME,
        label: "Resolve price",
        description: "Resolves the frozen price and tax of an order position from price tables, provided prices, price rules and the tax matrix",
        icon: "sell",
        inputs: {
            positionHid: field("positionHid", "string", "Order position hid"),
            force: field("force", "boolean", "Drop a manual choice", true),
        },
        outputs: {
            changed: field("changed", "boolean", "Changed"),
            price: field("price", "unknown", "Price document", true),
            tax: field("tax", "unknown", "Tax document", true),
            unitPrice: field("unitPrice", "number", "Unit price", true),
            totalPrice: field("totalPrice", "number", "Total price", true),
            reason: field("reason", "string", "Reason when nothing was resolved", true),
            warnings: field("warnings", "unknown", "Warnings", true),
        },
    });

    node.onExecute(async ({ inputs }) => {
        const positionHid = typeof inputs.positionHid === "string" ? inputs.positionHid.trim() : "";
        if (!positionHid) {
            throw new Error(`Node "${NODE_NAME}": input "positionHid" is required`);
        }
        const result = await resolveForRequest(client, { positionHid, force: inputs.force === true }, new Date(), providers);
        for (const warning of result.warnings) {
            console.warn(`[${NODE_NAME}] ${positionHid}: ${warning}`);
        }
        return {
            outputs: {
                changed: result.changed,
                price: result.price,
                tax: result.tax,
                unitPrice: result.unitPrice,
                totalPrice: result.totalPrice,
                reason: result.reason,
                warnings: result.warnings,
            },
        };
    });

    return node;
}
