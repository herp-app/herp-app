import { describe, expect, it } from "@jest/globals";
import type { IValues } from "herp-types";
import type { IProviderSource } from "./providerProfile.js";
import { loadProvider, readProvider } from "./providerProfile.js";

/**
 * @file Specs of the provider lookup: the job's tenant first, the default tenant's after, and the
 * records a node must not ask.
 */

const LM_STUDIO: IValues = {
    _hid: "Content__ai__aiProvider.1",
    providerName: "LM Studio",
    providerAdapter: "openai-compatible",
    providerBaseUrl: " http://localhost:1234/v1 ",
    providerDefaultModel: "qwen3-8b",
    providerActive: true,
};

function source(records: { own?: IValues; shared?: IValues }) {
    const calls: Array<{ tenant?: string | null } | undefined> = [];
    const content: IProviderSource = {
        getRaw: async <T extends IValues>(_id: string, _query?: unknown, options?: { tenant?: string | null }) => {
            calls.push(options);
            return (options?.tenant === null ? records.shared : records.own) as T;
        },
    };
    return { content, calls };
}

describe("loadProvider", () => {

    it("reads the provider in the job's tenant", async () => {
        const { content, calls } = source({ own: LM_STUDIO });

        await expect(loadProvider(content, "Content__ai__aiProvider.1")).resolves.toEqual({
            hid: "Content__ai__aiProvider.1", name: "LM Studio", adapter: "openai-compatible",
            baseUrl: "http://localhost:1234/v1", apiKey: undefined, defaultModel: "qwen3-8b",
        });
        expect(calls).toEqual([undefined]);
    });

    it("falls back to the default tenant's provider", async () => {
        const { content, calls } = source({ shared: LM_STUDIO });

        await expect(loadProvider(content, "Content__ai__aiProvider.1")).resolves.toMatchObject({ name: "LM Studio" });
        expect(calls).toEqual([undefined, { tenant: null }]);
    });

    it("fails on a provider that exists nowhere or is deleted", async () => {
        await expect(loadProvider(source({}).content, "Content__ai__aiProvider.9")).rejects.toThrow("AI provider Content__ai__aiProvider.9 does not exist");
        await expect(loadProvider(source({ own: { ...LM_STUDIO, deleted: true } }).content, "Content__ai__aiProvider.1")).rejects.toThrow("does not exist");
    });
});

describe("readProvider", () => {

    it("refuses an inactive or incomplete provider", () => {
        expect(() => readProvider({ ...LM_STUDIO, providerActive: false })).toThrow('AI provider "LM Studio" is inactive');
        expect(() => readProvider({ ...LM_STUDIO, providerBaseUrl: "" })).toThrow("needs a base URL");
        expect(() => readProvider({ ...LM_STUDIO, providerDefaultModel: " " })).toThrow("names no default model");
        expect(() => readProvider({ ...LM_STUDIO, providerAdapter: "anthropic" })).toThrow("needs an API key");
        expect(() => readProvider({ ...LM_STUDIO, providerAdapter: "gemini" })).toThrow("has no known protocol: gemini");
    });
});
