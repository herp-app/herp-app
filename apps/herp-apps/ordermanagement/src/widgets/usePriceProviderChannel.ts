import * as herpWidget from "herp-widget";
import { PRICE_PROVIDER_CHANNEL } from "../pricing/providerChannel.js";

/**
 * @file The entries of the price provider channel (see pricing/providerChannel.ts) in the form the
 * widget renders in. Widget channels came with widget API 1.7.0: the namespace import keeps the
 * bundle loading on an older host, where there is no channel and no provider is computing.
 */

const NO_ENTRIES: Readonly<Record<string, unknown>> = Object.freeze({});

function useNoChannel(): Readonly<Record<string, unknown>> {
    return NO_ENTRIES;
}

function useChannel(): Readonly<Record<string, unknown>> {
    return herpWidget.useContextChannel(PRICE_PROVIDER_CHANNEL);
}

/** The channel's entries, by `<provider app hid>:<key>`. Chosen once, so the hook order stays fixed. */
export const usePriceProviderChannel: () => Readonly<Record<string, unknown>> =
    typeof herpWidget.useContextChannel === "function" ? useChannel : useNoChannel;
