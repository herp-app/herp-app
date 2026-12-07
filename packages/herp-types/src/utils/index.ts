/**
 * @file Barrel of `herp-types/utils`: the shared runtime helpers (field state, schema runner, app
 * caller, tenant and user-token headers, the bundle path rule of app widgets and palette panels, the
 * command and weight rules of palette entries, the signature the core puts on a call to an app, hids,
 * file references, permission schema and the acting-app allow-list, mobile bridge and QR parsers,
 * task delivery/scanner helpers, random ids, default labels, fractional ranks, bindings keys, colour
 * values, relative refs of package markdown, label-placement resolution, the layout page-area rule,
 * the sidebar rail helpers and rule, enumeration items in both shapes, stable stringify).
 */
export { generateFieldState } from "./generateFieldState.js";
export type { GenerateFieldStateConfig } from "./generateFieldState.js";
export { schemaRunner } from "./schemaRunner.js";
export { appSafeName } from "./appSafeName.js";
export { isValidWidgetEntry } from "./widgetEntry.js";
export { PALETTE_COMMAND_PATTERN, isValidPaletteCommand } from "./paletteCommand.js";
export { PALETTE_ENTRY_WEIGHT_DEFAULT, PALETTE_ENTRY_WEIGHT_MAX, PALETTE_ENTRY_WEIGHT_MIN, isValidPaletteWeight } from "./paletteWeight.js";
export { APP_CALLER_HEADER, APP_USER_TOKEN_HEADER, TENANT_HEADER, callerOf, tenantOf, userTokenOf } from "./appCaller.js";
export { CORE_SIGNATURE_ALGORITHM, CORE_SIGNATURE_MAX_AGE_MS, CORE_SIGNED_HEADERS, coreSignatureHeader, coreSigningString, parseSignatureHeader } from "./coreSignature.js";
export type { ICoreSignature, ICoreSignedRequest } from "./coreSignature.js";
export { ITEM_HID_TYPE, itemHidOf, newItemHid } from "./itemHid.js";
export { bindingEntriesOf, bindingKeyOf, parseBindingKey } from "./bindingKey.js";
export { decodeDataUri, isAppFileReference, isFileReference, isInlineFileReference, isTaskFileReference } from "./fileReference.js";
export { ACTING_APP_ACTIONS, CLOUD_PERMISSION_SCHEMA, IDENTITY_PERMISSION_SCHEMA, OWN_ACTIONS, grantSchemaCovers, isActingAppCheck, isActingAppEntry, isAdministratorEntry, isAdministratorGrant, isCloudManageEntry, isCloudManageGrant, isIdentityEntry, isIdentityGrant, isOwnAction, ownActionOf, specialFlagSchema } from "./permissionSchema.js";
export type { OwnAction } from "./permissionSchema.js";
export { MOBILE_BRIDGE_MAX_MESSAGE_BYTES, MOBILE_BRIDGE_VERSION, MOBILE_OPEN_EXTERNAL_PROTOCOLS, MOBILE_SCREEN_KINDS, MOBILE_TASK_BUTTON_COLORS, MOBILE_TASK_BUTTON_MAX_KEY_LENGTH, MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH, MOBILE_TASK_BUTTONS_MAX, MOBILE_VIEWPORT_MAX_BOTTOM_INSET, parseMobilePageMessage, parseMobileShellMessage, toMobileTaskButton } from "./mobileBridge.js";
export type { MobileTaskButtonInput } from "./mobileBridge.js";
export { randomUuid } from "./randomUuid.js";
export { DEFAULT_LABEL_FIELDS, defaultLabelOf } from "./defaultLabel.js";
export { COLOR_ACCENT_NAMES, COLOR_SEMANTIC_NAMES, LEGACY_COLOR_ALIASES, isColorValue, toColorValue } from "./colorValue.js";
export type { ColorAccentName, ColorSemanticName } from "./colorValue.js";
export { relativeDirOf, resolveRelativeRef } from "./relativeRef.js";
export { resolveLabelPlacement } from "./labelPlacement.js";
export type { ResolveLabelPlacementArgs } from "./labelPlacement.js";
export { canPlacePageArea, layoutChildRegions, pageAreaViolations } from "./layoutPageAreas.js";
export { CONTAINER_SLOTS, containerPlacementViolations, containerSlotKey, containerSlotsOf, isContainerElement, isContainerKind, parseContainerSlotKey, resolvePlacementSlots } from "./layoutContainers.js";
export type { ContainerPlacementViolation, ResolvedPlacementSlot } from "./layoutContainers.js";
export { freeSidebarRailSectionId, layoutSlotRegion, layoutTreeSlotIds, sidebarRailSlotIds, sidebarRailViolations } from "./layoutSidebarRail.js";
export type { SidebarRailViolation } from "./layoutSidebarRail.js";
export { enumerationItem, enumerationItemLabel, enumerationItems, toEnumerationItem } from "./enumerationItems.js";
export type { EnumerationItemsHolder } from "./enumerationItems.js";
export type { PageAreaViolation } from "./layoutPageAreas.js";
export { MOBILE_API_PATH, MOBILE_CONNECTION_MAX_BYTES, MOBILE_CONNECTION_MAX_NAME_LENGTH, MOBILE_CONNECTION_MAX_SSID_BYTES, MOBILE_CONNECTION_VERSION, MOBILE_PAGE_PATH, parseMobileConnection } from "./mobileConnection.js";
export { RANK_STEP, rankBetween } from "./rankBetween.js";
export { stableStringify } from "./stableStringify.js";
