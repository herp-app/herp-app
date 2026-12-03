import { describe, expect, it } from "@jest/globals";
import type { IListResponse, IValues } from "herp-types";
import type { IAssistantProviderSource } from "./assistantProvider.js";
import * as assistantProvider from "./assistantProvider.js";
import { NoAssistantProvider, loadAssistantProvider } from "./assistantProvider.js";

/**
 * @file Specs of the assistant's provider: the oldest active provider (by createdAt) with "Use for
 * the assistant", of the one set of providers the installation has (the entity has no tenant). No other provider can be named: there is no
 * conversation that could name one.
 */

const provider = (n: number, extra: Record<string, unknown> = {}): IValues => ({
    _hid: `Content__ai__aiProvider.${String(n).padStart(24, "0")}`,
    providerName: `Provider ${n}`,
    providerAdapter: "openai-compatible",
    providerBaseUrl: "http://localhost:1234/v1",
    providerDefaultModel: `model-${n}`,
    providerActive: true,
    providerAssistant: true,
    ...extra,
});

function source(own: IValues[], shared: IValues[] = []) {
    const calls: Array<{ call: string; tenant?: string | null; filter?: string; sort?: string }> = [];
    const content: IAssistantProviderSource = {
        revealSecret: async (hid: string) => `key-of-${hid}`,
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: { filter?: string; sort?: string }, options?: { tenant?: string | null; signal?: AbortSignal }) => {
            calls.push({ call: `list ${bundle}/${entity}`, ...(options ? { tenant: options.tenant } : {}), filter: params?.filter, sort: params?.sort });
            const listed = options?.tenant === null ? shared : own;
            // Like herp: in the order the sort asks for, else as stored.
            const oldestFirst = params?.sort !== undefined && (JSON.parse(params.sort) as { createdAt?: number }).createdAt === 1;
            const rows = oldestFirst ? [...listed].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))) : listed;
            return { data: rows, length: rows.length } as IListResponse<T>;
        },
    };
    return { content, calls };
}

describe("loadAssistantProvider", () => {

    it("takes the first active provider with the assistant switch, of the one set of the installation", async () => {
        const { content, calls } = source([provider(1, { providerAssistant: false }), provider(2, { providerActive: false }), provider(3), provider(4)]);

        await expect(loadAssistantProvider(content)).resolves.toMatchObject({ name: "Provider 3", defaultModel: "model-3" });
        expect(calls).toHaveLength(1);
        expect(calls[0].call).toBe("list ai/aiProvider");
        expect(JSON.parse(calls[0].filter ?? "{}")).toEqual({ _hid: "", fields: { providerAssistant: { $eq: true }, deleted: { $ne: true } } });
    });

    it("takes the oldest of several by createdAt, whatever order herp stores them in", async () => {
        const { content, calls } = source([
            provider(1, { createdAt: "2026-11-20T10:00:00.000Z" }),
            provider(2, { createdAt: "2026-11-02T10:00:00.000Z", providerActive: false }),
            provider(3, { createdAt: "2026-11-10T10:00:00.000Z" }),
            provider(4, { createdAt: "2026-11-15T10:00:00.000Z" }),
        ]);

        await expect(loadAssistantProvider(content)).resolves.toMatchObject({ name: "Provider 3" });
        expect(JSON.parse(calls[0].sort ?? "{}")).toEqual({ createdAt: 1 });
    });

    it("reads the providers once and names no tenant: they belong to the installation", async () => {
        const { content, calls } = source([provider(1, { deleted: true })], [provider(5)]);

        await expect(loadAssistantProvider(content)).rejects.toBeInstanceOf(NoAssistantProvider);
        expect(calls.map(({ tenant }) => tenant)).toEqual([undefined]);
    });

    it("fails with what the admin has to do when there is none", async () => {
        const { content } = source([], [provider(1, { providerAssistant: undefined })]);

        await expect(loadAssistantProvider(content)).rejects.toThrow('No AI provider is set up for the assistant. An administrator switches on "Use for the assistant" on an active provider.');
    });

    it("fails with the typed NoAssistantProvider when there is none, so a turn can say why", async () => {
        const { content } = source([], []);

        await expect(loadAssistantProvider(content)).rejects.toBeInstanceOf(NoAssistantProvider);
    });

    it("fails with a plain error, not NoAssistantProvider, on an incomplete provider", async () => {
        const { content } = source([provider(1, { providerDefaultModel: "" })]);

        await expect(loadAssistantProvider(content)).rejects.not.toBeInstanceOf(NoAssistantProvider);
    });

    it("reads the key of the provider from the secret store", async () => {
        const first = provider(1, { providerApiKey: { $secretStatus: "set" } });
        const { content } = source([first]);

        await expect(loadAssistantProvider(content)).resolves.toMatchObject({ apiKey: `key-of-${String(first._hid)}` });
    });

    it("fails on an incomplete provider instead of trying the next", async () => {
        const { content } = source([provider(1, { providerDefaultModel: "" }), provider(2)]);

        await expect(loadAssistantProvider(content)).rejects.toThrow('AI provider "Provider 1" names no default model');
    });
});

describe("the provider of a conversation", () => {

    it("is gone: the assistant always answers with its own provider", () => {
        expect(Object.keys(assistantProvider).sort()).toEqual(["NoAssistantProvider", "loadAssistantProvider"]);
    });
});
