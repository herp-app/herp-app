import type { IValues, RestApiQueryString } from "herp-types";
import { isSecretStatusValue } from "herp-types";

/**
 * @file The provider record as the node needs it: one `aiProvider` from herp, read with the app's
 * key. Providers have no tenant (the entity opts out of the tenant scope), so a job of any tenant
 * reads the same record. Read per call and never cached, so no request carries another
 * one's state. The API key is a secret field: a read shows only whether one is stored, and the app
 * reads the key from herp's secret store (revealSecret, only the app that owns the entity may) when
 * one is. A local server without a key needs no such read. A plain text value is never used. A
 * caller's abort signal goes to the read of the key.
 */

export type ProviderAdapter = "openai-compatible" | "anthropic" | "openai";

const ADAPTERS: ReadonlyArray<ProviderAdapter> = ["openai-compatible", "anthropic", "openai"];

export interface IProviderProfile {
    hid: string;
    name: string;
    adapter: ProviderAdapter;
    baseUrl?: string;
    apiKey?: string;
    defaultModel: string;
}

/** The slice of herp-connect's content api that reads a secret field of the app's own records. */
export interface ISecretSource {
    revealSecret(hid: string, path: Array<string>, options?: { signal?: AbortSignal }): Promise<string | undefined>;
}

/** The slice of herp-connect's content api the lookup needs (mockable in specs). */
export interface IProviderSource extends ISecretSource {
    getRaw<T extends IValues>(id: string, query?: RestApiQueryString): Promise<T>;
}

/** The field of the provider's API key, a secret field. */
const API_KEY_FIELD = "providerApiKey";

function text(value: unknown): string | undefined {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function isRecord(value: unknown): value is IValues {
    return !!value && typeof value === "object" && typeof (value as IValues)._hid === "string";
}

/** The provider `hid` names. Fails on an unknown, inactive or incomplete provider rather than asking
 *  a model nobody configured. */
export async function loadProvider(source: IProviderSource, hid: string): Promise<IProviderProfile> {
    const record = await source.getRaw<IValues>(hid);
    if (!isRecord(record) || record.deleted === true) throw new Error(`AI provider ${hid} does not exist`);
    return readProvider(record, source);
}

/** The key from the secret store, when one is stored; only the message of a refusal, never its error object. */
async function apiKeyOf(record: IValues, name: string, secrets: ISecretSource, signal: AbortSignal | undefined): Promise<string | undefined> {
    if (!isSecretStatusValue(record[API_KEY_FIELD])) return undefined;
    try {
        return text(await secrets.revealSecret(String(record._hid), [API_KEY_FIELD], { signal }));
    } catch {
        throw new Error(`The API key of AI provider "${name}" cannot be read from herp's secret store.`);
    }
}

/** A provider record as a profile, with its key from the secret store. */
export async function readProvider(record: IValues, secrets: ISecretSource, signal?: AbortSignal): Promise<IProviderProfile> {
    const name = text(record.providerName) ?? String(record._hid);
    if (record.providerActive === false) throw new Error(`AI provider "${name}" is inactive`);
    const adapter = record.providerAdapter as ProviderAdapter;
    if (!ADAPTERS.includes(adapter)) throw new Error(`AI provider "${name}" has no known protocol: ${String(record.providerAdapter)}`);
    const defaultModel = text(record.providerDefaultModel);
    if (!defaultModel) throw new Error(`AI provider "${name}" names no default model`);
    const baseUrl = text(record.providerBaseUrl);
    if (adapter === "openai-compatible" && !baseUrl) throw new Error(`AI provider "${name}" needs a base URL`);
    const apiKey = await apiKeyOf(record, name, secrets, signal);
    if (adapter !== "openai-compatible" && !apiKey) throw new Error(`AI provider "${name}" needs an API key`);
    return { hid: String(record._hid), name, adapter, baseUrl, apiKey, defaultModel };
}
