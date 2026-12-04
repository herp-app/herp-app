import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IProviderProfile, ISecretSource } from "./providerProfile.js";
import { readProvider } from "./providerProfile.js";

/**
 * @file The provider a chat turn asks: the assistant's, the oldest active provider (by createdAt,
 * ascending) with the switch "Use for the assistant", of the one set of providers the installation
 * has (the entity has no tenant). A user cannot name another one. Read with the app's own connector on every
 * turn and never cached, so the access key stays out of what a user's token can do. The key comes
 * from herp's secret store, read with the app's own connector too. When there is
 * none the lookup fails with the typed `NoAssistantProvider`, so a turn can tell the panel why. The
 * turn's abort signal goes to both reads.
 */

/** The providers with the switch, oldest first, so the choice does not depend on how herp stores them. */
const ASSISTANT_PROVIDERS: RestApiQueryString = {
    filter: JSON.stringify({ _hid: "", fields: { providerAssistant: { $eq: true }, deleted: { $ne: true } } }),
    sort: JSON.stringify({ createdAt: 1 }),
    limit: 20,
};

/** The slice of herp-connect's content api the lookup needs: the app's own connector, which also reads the key. */
export interface IAssistantProviderSource extends ISecretSource {
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: { signal?: AbortSignal }): Promise<IListResponse<T>>;
}

/** No active provider has the switch "Use for the assistant". */
export class NoAssistantProvider extends Error {
    constructor() {
        super('No AI provider is set up for the assistant. An administrator switches on "Use for the assistant" on an active provider.');
        this.name = "NoAssistantProvider";
    }
}

function isAssistantProvider(record: IValues): boolean {
    return record.providerAssistant === true && record.providerActive !== false && record.deleted !== true;
}

async function firstOf(source: IAssistantProviderSource, signal: AbortSignal | undefined): Promise<IValues | undefined> {
    const list = await source.listRaw<IValues>("ai", "aiProvider", ASSISTANT_PROVIDERS, { signal });
    return (Array.isArray(list?.data) ? list.data : []).find(isAssistantProvider);
}

/** The assistant's provider. Fails when none is set up, or when the oldest one is incomplete. */
export async function loadAssistantProvider(source: IAssistantProviderSource, signal?: AbortSignal): Promise<IProviderProfile> {
    const record = await firstOf(source, signal);
    if (!record) throw new NoAssistantProvider();
    return readProvider(record, source, signal);
}
