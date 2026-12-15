import { describe, expect, it } from "@jest/globals";
import type { HerpAppNode } from "herp-app";
import type { IAppNodeConfiguration } from "herp-types";
import { NODE_NAME, registerSetProvidedPriceNode, type ISetProvidedPriceInputs, type ISetProvidedPriceOutputs } from "./setProvidedPriceNode.js";
import { eur } from "./types.js";

/**
 * @file Specs of the workflow node "Set provided price": its contract as the workflow designer
 * reads it, and what it answers for an upsert, a rewrite, an unchanged entry and a removal.
 */

type Execute = Parameters<HerpAppNode<ISetProvidedPriceInputs, ISetProvidedPriceOutputs, Record<string, unknown>>["onExecute"]>[0];

/** A host that keeps the node's contract and its execute handler. */
function fakeHost(): { configuration?: IAppNodeConfiguration; execute?: Execute; host: Parameters<typeof registerSetProvidedPriceNode>[0] } {
    const kept: { configuration?: IAppNodeConfiguration; execute?: Execute } = {};
    const host = {
        node<TInputs, TOutputs extends Record<string, unknown>, TConfig>(configuration: IAppNodeConfiguration): HerpAppNode<TInputs, TOutputs, TConfig> {
            kept.configuration = configuration;
            const node = { onExecute: (handler: Execute) => { kept.execute = handler; } };
            return node as unknown as HerpAppNode<TInputs, TOutputs, TConfig>;
        },
    };
    return Object.assign(kept, { host });
}

const SUPPLIER = "App.6100000000000000000000a1";
const stored = { _hid: "Item.6b15d6b751566c409ad74500", provider: SUPPLIER, key: "k1", tiers: [{ qty: 1, price: eur(2) }] };

async function run(inputs: ISetProvidedPriceInputs): Promise<ISetProvidedPriceOutputs> {
    const made = fakeHost();
    registerSetProvidedPriceNode(made.host);
    const result = await made.execute!({ jobId: "j", nodeId: "n", idempotencyKey: "j:n", config: {}, inputs, callback: { jobId: "j", token: "t" } });
    if (!("outputs" in result)) throw new Error("the node answered async");
    return result.outputs;
}

describe("node Set provided price", () => {
    it("declares its contract", () => {
        const made = fakeHost();
        registerSetProvidedPriceNode(made.host);
        expect(made.configuration?.name).toBe(NODE_NAME);
        expect(NODE_NAME).toBe("setProvidedPrice");
        expect(made.configuration?.label).toBe("Set provided price");
        expect(Object.keys(made.configuration?.inputs ?? {})).toEqual(["providedPrices", "entry", "remove"]);
        expect(Object.keys(made.configuration?.outputs ?? {})).toEqual(["providedPrices", "changed"]);
        expect(made.configuration?.inputs?.entry).toMatchObject({ _hid: "workflowNodeField.entry", type: "field", optional: false });
    });

    it("rewrites the entry of the same provider and key, keeping its item id", async () => {
        const next = { provider: SUPPLIER, key: "k1", tiers: [{ qty: 1, price: eur(1.8) }], inputHash: "h2" };
        expect(await run({ providedPrices: [stored], entry: next })).toEqual({ providedPrices: [{ ...next, _hid: stored._hid }], changed: true });
    });

    it("answers unchanged for the stored entry, so the workflow does not write", async () => {
        const { _hid: _ignored, ...same } = stored;
        expect(await run({ providedPrices: [stored], entry: same })).toEqual({ providedPrices: [stored], changed: false });
    });

    it("adds to a record that has no list yet, and removes an entry", async () => {
        const entry = { provider: SUPPLIER, key: "k2", tiers: [{ qty: 1, price: eur(3) }] };
        expect(await run({ providedPrices: "", entry })).toEqual({ providedPrices: [entry], changed: true });
        expect(await run({ providedPrices: [stored], entry: { provider: SUPPLIER, key: "k1" }, remove: true })).toEqual({ providedPrices: [], changed: true });
        // A remove flag from a text input of the designer.
        expect(await run({ providedPrices: [stored], entry: { provider: SUPPLIER, key: "k1" }, remove: "true" })).toEqual({ providedPrices: [], changed: true });
    });

    it("fails the node for an entry without provider and key", async () => {
        await expect(run({ providedPrices: [stored], entry: { key: "k1" } })).rejects.toThrow('Node "setProvidedPrice": the entry needs a provider and key');
    });
});
