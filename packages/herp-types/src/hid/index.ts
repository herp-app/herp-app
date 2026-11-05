/**
 * @file The one place for herp's hids (`<Type>.<24 hex>`, CLAUDE.md). It exports the `Hid<T>` brand,
 * the hid shape and its builder and readers (`toHid`, `isHid`, `hidType`, `hidHex`, `isHidHex`,
 * `isHidOfType`, `typeOfHidOrType`). It exports the parts of a type (`TYPE_SEPARATOR`, `typeFamilyOf`,
 * `typeMemberOf`, `joinType`), field types (`FIELD_TYPE_ROOT`, `fieldTypeOf`), content types
 * (`contentTypeOf`, `parseContentType`, `parseContentHid`) and `getHid`, which turns a reference
 * value into its hid string. api and web use these instead of their own regexes and `split` parsing.
 * The package root (`types.ts`) exports all of them again.
 */
export { FIELD_TYPE_ROOT, HID_HEX_PATTERN, HID_PATTERN, TYPE_SEPARATOR, asHid, fieldTypeOf, hidHex, hidPattern, hidType, isHid, isHidHex, isHidOfType, joinType, toHid, typeFamilyOf, typeMemberOf, typeOfHidOrType } from "./hid.js";
export type { Hid } from "./hid.js";
export { CONTENT_TYPE_ROOT, CONTENT_TYPE_SEPARATOR, contentTypeOf, parseContentHid, parseContentType } from "./contentType.js";
export type { IContentTypeRef } from "./contentType.js";
export { getHid } from "./getHid.js";
