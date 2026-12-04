import { describe, expect, it } from "@jest/globals";
import type { IValues } from "herp-types";
import type { IProviderSource } from "./providerProfile.js";
import { loadProvider, readProvider } from "./providerProfile.js";

/**
 * @file Specs of the provider lookup: one read of the record (providers have no tenant, so a job of
 * any tenant finds the same one), and the records a node must not ask. The API key is a secret field: a read shows only its status, and the
 * key comes from herp's secret store (revealSecret), only when one is stored. A local server
 * without a key needs no reveal, and a plain text value in the record is never used.
 */

const LM_STUDIO: IValues = {
    _hid: "Content__ai__aiProvider.1",
    providerName: "LM Studio",
    providerAdapter: "openai-compatible",
    providerBaseUrl: " http://localhost:1234/v1 ",
    providerDefaultModel: "qwen3-8b",
    providerActive: true,
};

const KEY_SET = { $secretStatus: "set" };

function source(records: { own?: IValues; shared?: IValues }, secrets: Record<string, string | Error> = {}) {
    const calls: Array<{ tenant?: string | null } | undefined> = [];
    const reveals: Array<{ hid: string; path: string[] }> = [];
    const content: IProviderSource = {
        getRaw: async <T extends IValues>(_id: string, _query?: unknown, options?: { tenant?: string | null }) => {
            calls.push(options);
            return (options?.tenant === null ? records.shared : records.own) as T;
        },
        revealSecret: async (hid: string, path: string[]) => {
            reveals.push({ hid, path });
            const secret = secrets[hid];
            if (secret instanceof Error) throw secret;
            return secret;
        },
    };
    return { content, calls, reveals };
}

describe("loadProvider", () => {

    it("reads the provider", async () => {
        const { content, calls } = source({ own: LM_STUDIO });

        await expect(loadProvider(content, "Content__ai__aiProvider.1")).resolves.toEqual({
            hid: "Content__ai__aiProvider.1", name: "LM Studio", adapter: "openai-compatible",
            baseUrl: "http://localhost:1234/v1", apiKey: undefined, defaultModel: "qwen3-8b",
        });
        expect(calls).toEqual([undefined]);
    });

    it("reads the provider once and names no tenant: providers belong to the installation", async () => {
        const { content, calls } = source({ shared: LM_STUDIO });

        await expect(loadProvider(content, "Content__ai__aiProvider.1")).rejects.toThrow("does not exist");
        expect(calls).toEqual([undefined]);
    });

    it("fails on a provider that exists nowhere or is deleted", async () => {
        await expect(loadProvider(source({}).content, "Content__ai__aiProvider.9")).rejects.toThrow("AI provider Content__ai__aiProvider.9 does not exist");
        await expect(loadProvider(source({ own: { ...LM_STUDIO, deleted: true } }).content, "Content__ai__aiProvider.1")).rejects.toThrow("does not exist");
    });
});

describe("readProvider", () => {

    const none = source({}).content;

    it("refuses an inactive or incomplete provider", async () => {
        await expect(readProvider({ ...LM_STUDIO, providerActive: false }, none)).rejects.toThrow('AI provider "LM Studio" is inactive');
        await expect(readProvider({ ...LM_STUDIO, providerBaseUrl: "" }, none)).rejects.toThrow("needs a base URL");
        await expect(readProvider({ ...LM_STUDIO, providerDefaultModel: " " }, none)).rejects.toThrow("names no default model");
        await expect(readProvider({ ...LM_STUDIO, providerAdapter: "anthropic" }, none)).rejects.toThrow("needs an API key");
        await expect(readProvider({ ...LM_STUDIO, providerAdapter: "gemini" }, none)).rejects.toThrow("has no known protocol: gemini");
    });

    it("reads a stored key from the secret store", async () => {
        const { content, reveals } = source({}, { [LM_STUDIO._hid as string]: "sk-secret" });

        const profile = await readProvider({ ...LM_STUDIO, providerAdapter: "anthropic", providerApiKey: KEY_SET }, content);

        expect(profile.apiKey).toBe("sk-secret");
        expect(reveals).toEqual([{ hid: LM_STUDIO._hid, path: ["providerApiKey"] }]);
    });

    it("asks the secret store nothing for a local server without a key", async () => {
        const { content, reveals } = source({});

        await expect(readProvider(LM_STUDIO, content)).resolves.toMatchObject({ apiKey: undefined });
        expect(reveals).toEqual([]);
    });

    it("never takes a plain text value of the record as the key", async () => {
        const { content, reveals } = source({});

        await expect(readProvider({ ...LM_STUDIO, providerAdapter: "anthropic", providerApiKey: "sk-plain" }, content)).rejects.toThrow("needs an API key");
        await expect(readProvider({ ...LM_STUDIO, providerApiKey: "sk-plain" }, content)).resolves.toMatchObject({ apiKey: undefined });
        expect(reveals).toEqual([]);
    });

    it("says that the key cannot be read when herp refuses it, without the error's details", async () => {
        const { content } = source({}, { [LM_STUDIO._hid as string]: Object.assign(new Error("Request failed with status code 403"), { config: { headers: { Authorization: "Bearer x" } } }) });

        await expect(readProvider({ ...LM_STUDIO, providerApiKey: KEY_SET }, content)).rejects.toThrow('The API key of AI provider "LM Studio" cannot be read from herp\'s secret store.');
    });
});
