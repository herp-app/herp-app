import { describe, expect, it } from "@jest/globals";
import { PRICE_PROVIDER_CHANNEL, computingProviders, failedProviders, liveStep, withoutFailed } from "./providerChannel.js";

/**
 * @file Specs of the price provider channel: the widget channel through which a provider's widget
 * tells the price widget that it computes. While one does, the price widget waits and resolves
 * once when all are done, so the price changes once and not first with a stale entry. A provider
 * whose run failed says so, and the price leaves its stale entry out.
 */

describe("price provider channel", () => {
    it("is named in the ordermanagement namespace", () => {
        expect(PRICE_PROVIDER_CHANNEL).toBe("ordermanagement.price");
    });

    it("names the providers that compute, in a stable order, and ignores other entries", () => {
        expect(computingProviders({})).toBe("");
        expect(computingProviders({
            "App.2:calculation": { state: "computing" },
            "App.1:shop": { state: "computing" },
            "App.3:other": { state: "done" },
            "App.4:broken": null,
            "App.5:text": "computing",
        })).toBe("App.1:shop,App.2:calculation");
    });
});

describe("failed providers", () => {
    const entry = (provider: string, key: string) => ({ provider, key, tiers: [{ qty: 1, price: 2 }] });

    it("names the providers whose run failed, in a stable order, and ignores other entries", () => {
        expect(failedProviders({})).toEqual([]);
        expect(failedProviders({
            "App.2:calculation": { state: "failed" },
            "App.1:shop": { state: "failed" },
            "App.3:other": { state: "computing" },
            "App.4:broken": null,
            "App.5:text": "failed",
        })).toEqual(["App.1:shop", "App.2:calculation"]);
    });

    it("leaves out the entries of failed providers and keeps the others", () => {
        const list = [entry("App.1", "calculation"), entry("App.1", "offer"), entry("App.2", "calculation")];
        expect(withoutFailed(list, ["App.1:calculation"])).toEqual([entry("App.1", "offer"), entry("App.2", "calculation")]);
    });

    it("keeps the list itself when nothing failed or no entry is left out", () => {
        const list = [entry("App.1", "calculation")];
        expect(withoutFailed(list, [])).toBe(list);
        expect(withoutFailed(list, ["App.9:calculation"])).toBe(list);
    });

    it("passes a missing list through", () => {
        expect(withoutFailed(undefined, ["App.1:calculation"])).toBeUndefined();
        expect(withoutFailed(null, ["App.1:calculation"])).toBeNull();
    });
});

describe("liveStep", () => {
    const ready = { hasArticle: true, hasQty: true, computing: "", liveKey: "b", lastLiveKey: "a" };

    it("resolves when the inputs moved and no provider computes", () => {
        expect(liveStep(ready)).toBe("resolve");
    });

    it("waits while a provider computes", () => {
        expect(liveStep({ ...ready, computing: "App.1:calculation" })).toBe("wait");
    });

    it("does nothing without an article or a quantity, or when the inputs did not move", () => {
        expect(liveStep({ ...ready, hasArticle: false })).toBe("idle");
        expect(liveStep({ ...ready, hasQty: false })).toBe("idle");
        expect(liveStep({ ...ready, lastLiveKey: "b" })).toBe("idle");
        expect(liveStep({ ...ready, lastLiveKey: "b", computing: "App.1:calculation" })).toBe("idle");
    });
});
