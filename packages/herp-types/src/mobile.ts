/**
 * Narrow entry for the native phone shell (`herp-types/mobile`): the bridge parsers, the QR
 * connection parser and the tenant header, without the `./utils` barrel, which pulls in
 * herp-expressions and date-fns. The runtime import graph of this entry is `Hid.js` only;
 * `mobile.test.ts` guards that.
 */
export {
    MOBILE_BRIDGE_MAX_MESSAGE_BYTES,
    MOBILE_BRIDGE_VERSION,
    MOBILE_OPEN_EXTERNAL_PROTOCOLS,
    MOBILE_SCREEN_KINDS,
    parseMobilePageMessage,
    parseMobileShellMessage,
} from "./utils/mobileBridge.js";
export {
    MOBILE_API_PATH,
    MOBILE_CONNECTION_MAX_BYTES,
    MOBILE_CONNECTION_MAX_NAME_LENGTH,
    MOBILE_CONNECTION_MAX_SSID_BYTES,
    MOBILE_CONNECTION_VERSION,
    MOBILE_PAGE_PATH,
    parseMobileConnection,
} from "./utils/mobileConnection.js";
export { TENANT_HEADER } from "./utils/appCaller.js";

export type * from "./IMobile.js";
export type * from "./IMobileBridge.js";
