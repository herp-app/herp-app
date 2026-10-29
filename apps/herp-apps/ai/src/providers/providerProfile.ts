import type { IValues, RestApiQueryString } from "herp-types";

/**
 * @file The provider record as the node needs it: one `aiProvider` from herp, read with the app's
 * key in the job's tenant and, failing that, in the default tenant — providers are infrastructure a
 * workflow of any tenant may name. Read per call and never cached, so no request carries another
 * one's state.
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

/** The slice of herp-connect's content api the lookup needs (mockable in specs). */
export interface IProviderSource {
    getRaw<T extends IValues>(id: string, query?: RestApiQueryString, options?: { tenant?: string | null }): Promise<T>;
}

function text(value: unknown): string | undefined {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function isRecord(value: unknown): value is IValues {
    return !!value && typeof value === "object" && typeof (value as IValues)._hid === "string";
}

/** The provider `hid` names, read in the job's tenant, else the default tenant's. Fails on an unknown,
 *  inactive or incomplete provider rather than asking a model nobody configured. */
export async function loadProvider(source: IProviderSource, hid: string): Promise<IProviderProfile> {
    const own = await source.getRaw<IValues>(hid);
    const record = isRecord(own) ? own : await source.getRaw<IValues>(hid, undefined, { tenant: null });
    if (!isRecord(record) || record.deleted === true) throw new Error(`AI provider ${hid} does not exist`);
    return readProvider(record);
}

/** A provider record as a profile. */
export function readProvider(record: IValues): IProviderProfile {
    const name = text(record.providerName) ?? String(record._hid);
    if (record.providerActive === false) throw new Error(`AI provider "${name}" is inactive`);
    const adapter = record.providerAdapter as ProviderAdapter;
    if (!ADAPTERS.includes(adapter)) throw new Error(`AI provider "${name}" has no known protocol: ${String(record.providerAdapter)}`);
    const defaultModel = text(record.providerDefaultModel);
    if (!defaultModel) throw new Error(`AI provider "${name}" names no default model`);
    const baseUrl = text(record.providerBaseUrl);
    if (adapter === "openai-compatible" && !baseUrl) throw new Error(`AI provider "${name}" needs a base URL`);
    const apiKey = text(record.providerApiKey);
    if (adapter !== "openai-compatible" && !apiKey) throw new Error(`AI provider "${name}" needs an API key`);
    return { hid: String(record._hid), name, adapter, baseUrl, apiKey, defaultModel };
}
