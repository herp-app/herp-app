/**
 * @file The data-context key of a widget channel (see contextChannel.ts). Every channel key starts
 * with `channel:`, so a channel never overwrites a core key like `formValues` or `currentUser`, and
 * the data context can tell a channel apart and keep it out of every synced document.
 */

const CHANNEL_PREFIX = "channel:";

/** The key of the channel `namespace`: inside a form it belongs to that form instance. */
export function channelKey(namespace: string, formId: string | null): string {
    return `${CHANNEL_PREFIX}${namespace}${formId ? `@${formId}` : ""}`;
}

/** Whether a data-context key is a widget channel. */
export function isChannelKey(key: string): boolean {
    return key.startsWith(CHANNEL_PREFIX);
}
