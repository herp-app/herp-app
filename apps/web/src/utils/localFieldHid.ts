import { fieldTypeOf, toHid } from "herp-types";

/**
 * @file Hids that the web makes on its own, for fields and widgets that exist only in the client.
 */

/**
 * Hids for field definitions that exist only CLIENT-SIDE: entries a widget
 * authors into a record VALUE (dynamic document schema entries) and transient
 * form schemas built around runtime data (e.g. the vocabulary term editor).
 * These are not config resources — `herp-cli hid` identities are reserved for
 * configuration files — but they still have to be well-formed 24-hex hids,
 * because they flow through code that parses and compares hids.
 *
 * With a `seed` the hash part is derived deterministically, so the id stays
 * stable across renders for the same seed — a form keeps its atoms bound to
 * the field while other parts of the schema change. Without a seed the id is
 * random (crypto-strength): it may end up persisted inside a record value and
 * must not collide there.
 */
export function localFieldHid(fieldType: string, seed?: string): string {
    return toHid(fieldTypeOf(fieldType), seed === undefined ? randomHash() : derivedHash(seed));
}

/** Same contract for a widget INSTANCE embedded in a record value (dynamic
 *  document schema entries) — never a config resource. */
export function localWidgetHid(): string {
    return toHid("FieldWidget", randomHash());
}

function randomHash(): string {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** FNV-1a over the seed, salted per round, until 24 hex chars exist. */
function derivedHash(seed: string): string {
    let out = "";
    for (let round = 0; out.length < 24; round++) {
        let hash = (0x811c9dc5 ^ round) >>> 0;
        for (let index = 0; index < seed.length; index++) {
            hash ^= seed.charCodeAt(index);
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        out += hash.toString(16).padStart(8, "0");
    }
    return out.slice(0, 24);
}
