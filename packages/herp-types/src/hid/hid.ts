/**
 * @file The hid itself. It holds the branded `Hid<T>` type and the hid shape (`<Type>.<24 hex>`)
 * as regexes. It builds a hid from a type and an id part and reads a hid string back (is it one,
 * its type, its id part, the type of a hid or a bare type name). It also builds and reads the parts
 * of a type, the family and the member around `TYPE_SEPARATOR`, and the field types. The file has
 * no imports, so every entry of herp-types (also `herp-types/mobile`) can load it.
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
 * It takes over the role of the old `ReferenceValue<T>` class.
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
 * Build a hid from a type and an id part, joined by a dot. `toHid("Entity", hex)` gives
 * `"Entity.<hex>"`. Nothing is checked, so any two strings are joined as they are. Use `isHid`
 * when the result must have the hid shape.
 */
export function toHid<T extends string>(type: T, hex: string): Hid<T> {
    return `${type}.${hex}` as Hid<T>;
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
 * Shape of the id part of a hid. It is the hex string of an ObjectId, so exactly 24 lowercase hex
 * digits. It is the id part of `HID_PATTERN`.
 */
export const HID_HEX_PATTERN = /^[0-9a-f]{24}$/;


/**
 * Type guard. Is `value` the id part of a hid? True only for a string of exactly 24 lowercase hex
 * digits. Uppercase hex, other lengths and anything that is not a string give false.
 */
export function isHidHex(value: unknown): value is string {
    return typeof value === "string" && HID_HEX_PATTERN.test(value);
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


/**
 * The member of a type. It is everything after the first `TYPE_SEPARATOR`, and it is set exactly
 * when `typeFamilyOf` is set. `"Field__string"` gives `"string"` and `"Content__a__b"` gives
 * `"a__b"`. It is undefined for `"Entity"` and for `"__x"`. Takes a type, not a hid.
 */
export function typeMemberOf(type: string): string | undefined {
    const separator = type.indexOf(TYPE_SEPARATOR);
    return separator > 0 ? type.slice(separator + TYPE_SEPARATOR.length) : undefined;
}


/**
 * Join a family and its members into one type, with `TYPE_SEPARATOR` between them.
 * `joinType("Version", "crm", "customers")` gives `"Version__crm__customers"`. With no members it
 * gives the family alone. The parts are not checked.
 */
export function joinType(family: string, ...members: string[]): string {
    return [family, ...members].join(TYPE_SEPARATOR);
}


/** The family of every field type, as in `Field__string`. */
export const FIELD_TYPE_ROOT = "Field";


/** The type of a field type name. `fieldTypeOf("string")` gives `"Field__string"`. The name is not checked. */
export function fieldTypeOf(fieldType: string): string {
    return `${FIELD_TYPE_ROOT}${TYPE_SEPARATOR}${fieldType}`;
}
