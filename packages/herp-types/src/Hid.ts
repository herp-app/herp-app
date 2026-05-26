/**
 * A reference identifier.
 *
 * Runtime shape: a plain `string` (`"Entity.661e..."`, `"Menu.6913..."` etc.).
 * Compile-time: branded with a type tag `T` so the type system can tell a
 * `Hid<"Entity">` apart from a `Hid<"Form">`, even though both are strings.
 *
 * Why a brand: hid strings carry the referenced type in their prefix (the
 * part before the dot). The brand lets function signatures express that
 * contract — `Resolver.resolve("Entity", hid)` requires a `Hid<"Entity">`,
 * not just any string. The brand is **structural-only**; there is no
 * runtime check beyond the prefix, and a plain string can be widened to
 * `Hid<T>` via `asHid` at trust boundaries (yml load, schema-validated
 * input, etc.).
 *
 * Replaces the role `ReferenceValue<T>` had before the
 * REFERENCE_VALUE_REFACTOR (see notes/REFERENCE_VALUE_REFACTOR_PLAN.md).
 * Lazy resolution now lives on `Resolver.resolve(type, hid)` /
 * `BaseCollection.resolve(path)`, separated from the stored value shape.
 */
export type Hid<T extends string = string> = string & {
    readonly __hidType?: T;
};


/**
 * Assert/widen a plain string to a `Hid<T>`. No runtime validation — this
 * is a marker only. Use at trust boundaries (yml loader, schema build,
 * inbound API after validation).
 */
export function asHid<T extends string>(s: string): Hid<T> {
    return s as Hid<T>;
}


/**
 * Extract the type prefix from a hid string. `"Entity.661e..."` → `"Entity"`,
 * `"Field__string.abc..."` → `"Field__string"`, `"Content__bundle__entity.abc..."`
 * → `"Content__bundle__entity"`. Returns `""` for inputs without a dot.
 */
export function hidType(hid: Hid | string): string {
    const idx = hid.indexOf(".");
    return idx > 0 ? hid.slice(0, idx) : "";
}


/**
 * Type guard: is `hid` a hid for the given type prefix? Used at trust
 * boundaries to narrow an incoming string into the right `Hid<T>` brand.
 */
export function isHidOfType<T extends string>(hid: unknown, type: T): hid is Hid<T> {
    return typeof hid === "string" && hidType(hid) === type;
}
