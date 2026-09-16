/**
 * Stable ids of items inside a `multiple` field (`options.stableItemIds`).
 *
 * An item id looks like every other hid — `Item.<24 hex>` — and is minted on both sides: the form
 * when an item is added, the API when an item arrives without one. The hex part is ObjectId-shaped
 * (timestamp + random) so it sorts by creation and never collides in practice; it is an identity,
 * not a database key.
 */
export const ITEM_HID_TYPE = "Item";

const HEX = "0123456789abcdef";

function randomHex(length: number): string {
    let out = "";
    const cryptoApi = typeof globalThis.crypto === "object" && globalThis.crypto && "getRandomValues" in globalThis.crypto ? globalThis.crypto : undefined;
    if (cryptoApi) {
        const bytes = new Uint8Array(Math.ceil(length / 2));
        cryptoApi.getRandomValues(bytes);
        for (const byte of bytes) out += HEX[byte >> 4] + HEX[byte & 15];
        return out.slice(0, length);
    }
    for (let i = 0; i < length; i += 1) out += HEX[Math.floor(Math.random() * 16)];
    return out;
}

/** A new item id: 4 bytes of seconds since the epoch, 8 random bytes. */
export function newItemHid(now = Date.now()): string {
    const seconds = Math.floor(now / 1000).toString(16).padStart(8, "0").slice(-8);
    return `${ITEM_HID_TYPE}.${seconds}${randomHex(16)}`;
}

/** The `_hid` of an item value, when it carries one. */
export function itemHidOf(value: unknown): string | undefined {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
    const hid = (value as { _hid?: unknown })._hid;
    return typeof hid === "string" && hid.length > 0 ? hid : undefined;
}
