import { useMemo } from "react";
import { useAppQuery } from "herp-widget";
import { rankingOfStates, type ProviderRanking, type ProviderState, type ProviderStates } from "../pricing/providedPrices.js";
import type { ProvidedPrice } from "../pricing/types.js";

/**
 * @file The state of the provider apps a widget shows entries of: installed or not, their label and
 * their place in the provider order, from the app's route `POST /price/providers`. Only the
 * providers of the shown entries are asked for.
 */

/** The app answering the price routes. */
export const DEFAULT_APP = "ordermanagement.herp.app";

export interface ProviderStatesView {
    /** The ranking of the asked apps; undefined while loading or when the app cannot tell. */
    ranking?: ProviderRanking;
    /** The state of one provider; undefined while loading. */
    stateOf: (provider: string) => ProviderState | undefined;
}

export function useProviderStates(entries: ReadonlyArray<Pick<ProvidedPrice, "provider">>, appName = DEFAULT_APP): ProviderStatesView {
    const providers = useMemo(() => [...new Set(entries.map((entry) => entry.provider))].sort(), [entries]);
    const { data } = useAppQuery<ProviderStates>({
        appName,
        path: "/price/providers",
        method: "POST",
        data: { providers },
        enabled: providers.length > 0,
        staleTime: 60_000,
    });
    return useMemo(() => ({
        ranking: rankingOfStates(data),
        stateOf: (provider: string) => data?.providers.find((state) => state.app === provider),
    }), [data]);
}
