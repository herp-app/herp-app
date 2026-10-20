import type { IScanTriggerCode } from "herp-types";
import type { IMobileConnectionTarget, IParseMobileConnectionOptions } from "herp-types/mobile";
import { classifyScannedCode, parseMobileConnection, parseScanCode } from "herp-types/mobile";

/**
 * @file What the phone makes of a scanned QR code, as pure functions. The home scan button's camera
 * (`triggerScanRead`) starts a herp scan code at once and gives a hint for anything else (a pairing
 * code, a foreign code) while scanning goes on; the scan-to-connect screen (`connectScanRead`)
 * pairs with a connection code and tells a herp scan code to connect first. Scanned text is only
 * ever parsed by the strict herp-types parsers: a scanned URL is never opened.
 */

/** Hint for a pairing code under the home scan button. */
export const SCAN_HINT_CONNECTION = "Connection code — change the server in Settings";
/** Hint for any code that is not a herp code. */
export const SCAN_HINT_FOREIGN = "Not a herp code";
/** Scan-to-connect: a herp scan code needs a connected phone. */
export const CONNECT_HINT_SCAN_CODE = "Connect first";
/** Scan-to-connect: anything else. */
export const CONNECT_HINT_FOREIGN = "Not a herp connection code";

export type TriggerScanRead =
    | { kind: "start"; code: IScanTriggerCode }
    | { kind: "hint"; text: string };

/** A code read by the home scan button: start its workflow, or a hint and scan on. */
export function triggerScanRead(raw: string, options: IParseMobileConnectionOptions = {}): TriggerScanRead {
    const kind = classifyScannedCode(raw, options);
    if (kind === "scan") {
        const code = parseScanCode(raw);
        if (code) return { kind: "start", code };
    }
    return { kind: "hint", text: kind === "connection" ? SCAN_HINT_CONNECTION : SCAN_HINT_FOREIGN };
}

export type ConnectScanRead =
    | { kind: "connect"; target: IMobileConnectionTarget }
    | { kind: "refuse"; text: string };

/** A code read on the scan-to-connect screen: pair with it, or why not. */
export function connectScanRead(raw: string, options: IParseMobileConnectionOptions = {}): ConnectScanRead {
    const target = parseMobileConnection(raw, options);
    if (target) return { kind: "connect", target };
    return { kind: "refuse", text: classifyScannedCode(raw, options) === "scan" ? CONNECT_HINT_SCAN_CODE : CONNECT_HINT_FOREIGN };
}
