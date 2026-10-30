/**
 * @file The hid itself: the branded `Hid<T>` type, the hid shape (`<Type>.<24 hex>`) as regexes, the
 * readers of a hid string (is it one, its type, its hex id part, the type of a hid or a bare type
 * name) and of a type (its family, the segment before `TYPE_SEPARATOR`). Dependency-free, so every
 * entry of herp-types (including `herp-types/mobile`) can load it.
 */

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
 * Shape of every hid string: a type prefix (`Entity`, `Field__string`,
 * `Content__bundle__entity`, …) and a 24-hex-char ObjectId (lowercase), joined by a dot.
 */
export const HID_PATTERN = /^[A-Za-z][A-Za-z0-9_]*\.[0-9a-f]{24}$/;


/**
 * Shape of a hid of one given type: `hidPattern("FieldWidget")` matches
 * `FieldWidget.<24 lowercase hex>` and nothing else (the type is taken literally).
 */
export function hidPattern(type: string): RegExp {
    return new RegExp(`^${type.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.[0-9a-f]{24}$`);
}


/**
 * Type guard: does `value` have the shape of a hid string
 * (`<TypePrefix>.<24-hex ObjectId>`)? Use wherever "is this string a
 * reference?" must be decided from the value alone — a dotted plain string
 * like `"1.2.3"` is NOT a hid.
 */
export function isHid(value: unknown): value is Hid {
    return typeof value === "string" && HID_PATTERN.test(value);
}


/**
 * Extract the type prefix from a hid string. `"Entity.661e..."` → `"Entity"`,
 * `"Field__string.abc..."` → `"Field__string"`, `"Content__bundle__entity.abc..."`
 * → `"Content__bundle__entity"`. Returns `""` for inputs without a dot (or with
 * nothing before it).
 */
export function hidType(hid: Hid | string): string {
    const idx = hid.indexOf(".");
    return idx > 0 ? hid.slice(0, idx) : "";
}


/**
 * Extract the id part (the 24-hex ObjectId) from a hid string: everything after the first dot.
 * `"Entity.661e..."` → `"661e..."`. Returns `""` for inputs without a dot. The shape of the part is
 * not checked — use `isHid` for that.
 */
export function hidHex(hid: Hid | string): string {
    const idx = hid.indexOf(".");
    return idx >= 0 ? hid.slice(idx + 1) : "";
}


/**
 * The type a value names when it is either a hid or a bare type name: the part before the first
 * dot, or the whole value when it has no dot. `"Entity.661e..."` → `"Entity"`, `"Entity"` →
 * `"Entity"`. Unlike `hidType`, a string without an id part is taken as the type name itself
 * (permission schemas, reference targets and hids share this reading).
 */
export function typeOfHidOrType(value: Hid | string): string {
    const idx = value.indexOf(".");
    return idx >= 0 ? value.slice(0, idx) : value;
}


/**
 * Type guard: is `hid` a hid for the given type prefix? Used at trust
 * boundaries to narrow an incoming string into the right `Hid<T>` brand.
 * Only the prefix is compared — the id part's shape is not checked (combine
 * with `isHid` for that).
 */
export function isHidOfType<T extends string>(hid: unknown, type: T): hid is Hid<T> {
    return typeof hid === "string" && hidType(hid) === type;
}


/**
 * The separator between the segments of a type: `Field__string` (family `Field`, member `string`),
 * `Content__<bundle>__<entity>`. Content types reuse it as `CONTENT_TYPE_SEPARATOR`.
 */
export const TYPE_SEPARATOR = "__";


/**
 * The family of a type: the segment before the first `TYPE_SEPARATOR` when it is non-empty.
 * `"Field__string"` → `"Field"`, `"Content__a__b"` → `"Content"`; undefined for a type without the
 * separator (`"Entity"`) or with nothing before it (`"__x"`). Takes a type, not a hid — read the
 * hid's type first (`typeOfHidOrType`).
 */
export function typeFamilyOf(type: string): string | undefined {
    const separator = type.indexOf(TYPE_SEPARATOR);
    return separator > 0 ? type.slice(0, separator) : undefined;
}
