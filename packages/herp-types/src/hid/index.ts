/**
 * @file The one place for herp's hids (`<Type>.<24 hex>`, CLAUDE.md): the `Hid<T>` brand, the hid
 * shape and its readers (`isHid`, `hidType`, `hidHex`, `isHidOfType`, `typeOfHidOrType`), the family
 * of a type (`TYPE_SEPARATOR`, `typeFamilyOf`), content types (`contentTypeOf`, `parseContentType`,
 * `parseContentHid`) and `getHid`, the stringifier of a reference value. api and web use these
 * instead of their own regexes and `split` parsing.
 * Re-exported from the package root (via `Hid.ts`).
 */
export { HID_PATTERN, TYPE_SEPARATOR, asHid, hidHex, hidPattern, hidType, isHid, isHidOfType, typeFamilyOf, typeOfHidOrType } from "./hid.js";
export type { Hid } from "./hid.js";
export { CONTENT_TYPE_ROOT, CONTENT_TYPE_SEPARATOR, contentTypeOf, parseContentHid, parseContentType } from "./contentType.js";
export type { IContentTypeRef } from "./contentType.js";
export { getHid } from "./getHid.js";
