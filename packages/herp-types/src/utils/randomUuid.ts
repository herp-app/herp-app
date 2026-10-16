/** The part of the Web Crypto API the generator needs. */
type CryptoSource = {
    randomUUID?: () => string;
    getRandomValues: (array: Uint8Array) => Uint8Array;
};

/**
 * RFC 4122 version 4 UUID.
 *
 * Browsers expose `crypto.randomUUID` only in secure contexts (https, localhost). A page served
 * over plain http on a LAN address — the desktop opened via `http://<ip>:5050`, the phone's
 * WebView in a dev setup — has no `randomUUID`, but `getRandomValues` works everywhere, so the
 * UUID is built from it in that case.
 */
export function randomUuid(source?: CryptoSource): string {
    const crypto = source ?? (globalThis as unknown as { crypto?: CryptoSource }).crypto;
    if (!crypto) {
        throw new Error("randomUuid: no Web Crypto API available");
    }
    if (typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    // Version 4 and the RFC 4122 variant.
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
