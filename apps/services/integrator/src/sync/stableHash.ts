import Crypto from "crypto";

/**
 * Deterministic JSON serializer (sorted keys, ISO dates).
 *
 * `JSON.stringify` is non-deterministic for objects whose keys arrive in
 * different orders, so the same row can hash to different digests across DB
 * drivers — producing spurious "changed" detections. This walker normalises
 * everything to a stable shape.
 */
export function stableStringify(input: unknown): string {
    return JSON.stringify(normalize(input));
}

function normalize(value: unknown): unknown {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    if (Buffer.isBuffer(value)) return value.toString("base64");
    if (Array.isArray(value)) return value.map(normalize);
    if (typeof value === "object") {
        const obj = value as Record<string, unknown>;
        const sorted: Record<string, unknown> = {};
        for (const key of Object.keys(obj).sort()) {
            sorted[key] = normalize(obj[key]);
        }
        return sorted;
    }
    return value;
}

/** md5 of a stable serialization. Not used for security, only change detection. */
export function stableHash(input: unknown, ignoreKeys: string[] = []): string {
    let prepared = input;
    if (input && typeof input === "object" && !Array.isArray(input) && ignoreKeys.length > 0) {
        const clone: Record<string, unknown> = { ...(input as Record<string, unknown>) };
        for (const k of ignoreKeys) delete clone[k];
        prepared = clone;
    }
    return Crypto.createHash("md5").update(stableStringify(prepared), "utf8").digest("hex");
}
