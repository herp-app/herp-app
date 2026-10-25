/**
 * @file Compatibility entry of the hid module: everything hid-related lives in `./hid/` and is
 * re-exported here, so the package root (`types.ts`) and existing `Hid.js` imports keep working.
 */
export * from "./hid/index.js";
