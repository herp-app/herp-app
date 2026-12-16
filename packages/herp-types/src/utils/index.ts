/**
 * @file Barrel of `herp-types/utils`: the runtime helpers apps share with the core (the app caller,
 * tenant and user-token headers, the signature the core puts on a call to an app, the bundle path
 * rule of app widgets and palette panels, the command and weight rules of palette entries, random
 * ids, relative refs of package markdown, enumeration items in both shapes, stable stringify).
 * Helpers only the core needs live in `herp-core`.
 */
export { appSafeName } from "./appSafeName.js";
export { isValidWidgetEntry } from "./widgetEntry.js";
export { PALETTE_COMMAND_PATTERN, isValidPaletteCommand } from "./paletteCommand.js";
export { PALETTE_ENTRY_WEIGHT_DEFAULT, PALETTE_ENTRY_WEIGHT_MAX, PALETTE_ENTRY_WEIGHT_MIN, isValidPaletteWeight } from "./paletteWeight.js";
export { APP_CALLER_HEADER, APP_USER_TOKEN_HEADER, TENANT_HEADER, callerOf, tenantOf, userTokenOf } from "./appCaller.js";
export { CORE_SIGNATURE_ALGORITHM, CORE_SIGNATURE_MAX_AGE_MS, CORE_SIGNED_HEADERS, coreSignatureHeader, coreSigningString, parseSignatureHeader } from "./coreSignature.js";
export type { ICoreSignature, ICoreSignedRequest } from "./coreSignature.js";
export { randomUuid } from "./randomUuid.js";
export { relativeDirOf, resolveRelativeRef } from "./relativeRef.js";
export { enumerationItem, enumerationItemLabel, enumerationItems, toEnumerationItem } from "./enumerationItems.js";
export type { EnumerationItemsHolder } from "./enumerationItems.js";
export { stableStringify } from "./stableStringify.js";
