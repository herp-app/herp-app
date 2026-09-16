import { useCallback, useMemo, useState } from "react";
import { createAppApi } from "herp-widget";
import { providerOf, type Provider, type ProviderConfiguration, type ProviderRequest, type ProviderResponse } from "../pricing/provider.js";
import { errorText } from "./priceFormat.js";

export interface ProviderCall {
    provider: Provider | undefined;
    busy: boolean;
    error: string | null;
    call: (request: ProviderRequest) => Promise<ProviderResponse | null>;
}

/** The provider a widget instance is configured with, and one call to it. Without a provider `call` answers null. */
export function useProvider(configuration: ProviderConfiguration | undefined): ProviderCall {
    const provider = useMemo(() => providerOf(configuration), [configuration?.providerApp, configuration?.providerPath]); // eslint-disable-line react-hooks/exhaustive-deps
    const api = useMemo(() => (provider ? createAppApi(provider.app) : null), [provider]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const call = useCallback(async (request: ProviderRequest): Promise<ProviderResponse | null> => {
        if (!api || !provider) return null;
        setBusy(true);
        setError(null);
        try {
            const response = await api.post<ProviderResponse>(provider.path, request);
            return response.data;
        } catch (e) {
            setError(errorText(e));
            return null;
        } finally {
            setBusy(false);
        }
    }, [api, provider]);

    return { provider, busy, error, call };
}
