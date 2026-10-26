import type { IParseMobileConnectionOptions } from "../IMobile.js";
import { parseMobileConnection } from "./mobileConnection.js";
import { hidPattern } from "../hid/index.js";

/**
 * @file The plaintext herp scan code (v1) a printed QR code carries to start a workflow through
 * its scan trigger: `{"herp":"scan","v":1,"w":"<Workflow hid>","k":"<key>","d":{…}}`. The builder
 * writes the keys in this fixed order and leaves `d` out when it is empty; the strict parser is
 * the only way a scanned text reaches a request path, and `classifyScannedCode` sorts any scanned
 * text into a herp scan code, a pairing (connection) code or a foreign code. The payload `d` is
 * plain data the scan trigger's schema validates; it is never a secret or an authorisation.
 * Dependency-free on purpose (besides the dependency-free hid module): `herp-types/mobile`
 * re-exports it (see `mobile.test.ts`).
 */

/** Value of the `herp` marker of a scan code. */
export const SCAN_CODE_MARKER = "scan";

/** The scan code version `parseScanCode` accepts and `buildScanTriggerCode` writes. */
export const SCAN_CODE_VERSION = 1;

/** Largest scan code, in UTF-8 bytes (the whole JSON text). The scan trigger caps its payload
 *  at the same size. */
export const SCAN_CODE_MAX_BYTES = 1024;

/** Longest scan trigger key, in characters. */
export const SCAN_CODE_KEY_MAX_LENGTH = 64;

/** A scan trigger key: 1–64 characters of `A-Z a-z 0-9 _ . -`. */
export const SCAN_CODE_KEY_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

/** The workflow a scan code names: a `Workflow` hid with its 24-digit hex object id. */
export const SCAN_CODE_WORKFLOW_PATTERN = hidPattern("Workflow");

/** One payload value of a scan code: flat only. */
export type ScanCodeValue = string | number | boolean | string[];

/** The payload of a scan code (`d`): flat values by field name. */
export type ScanCodeData = Record<string, ScanCodeValue>;

/** A scan code, read or to be written. */
export interface IScanTriggerCode {
    /** Workflow hid (`w`). */
    workflow: string;
    /** Key of the workflow's scan trigger (`k`). */
    key: string;
    /** Payload (`d`); empty when the code carries none. */
    data: ScanCodeData;
}

/** What a scanned text is: a herp scan code, a pairing code, or anything else. */
export type ScannedCodeKind = "scan" | "connection" | "foreign";

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function utf8Length(value: string): number {
    return new TextEncoder().encode(value).length;
}

/** Whether a value is a valid scan trigger key (see {@link SCAN_CODE_KEY_PATTERN}). */
export function isScanTriggerKey(raw: unknown): raw is string {
    return typeof raw === "string" && SCAN_CODE_KEY_PATTERN.test(raw);
}

function isScanCodeValue(value: unknown): value is ScanCodeValue {
    if (typeof value === "string" || typeof value === "boolean") return true;
    if (typeof value === "number") return Number.isFinite(value);
    return Array.isArray(value) && value.every(item => typeof item === "string");
}

/** The payload as a fresh flat map (own data properties only), or undefined when a value or
 *  name is not allowed. */
function readData(raw: unknown): ScanCodeData | undefined {
    if (raw === undefined) return {};
    if (!isRecord(raw)) return undefined;
    const entries: Array<[string, ScanCodeValue]> = [];
    for (const [name, value] of Object.entries(raw)) {
        if (name.length === 0 || !isScanCodeValue(value)) return undefined;
        entries.push([name, Array.isArray(value) ? [...value] : value]);
    }
    return Object.fromEntries(entries);
}

/**
 * Parse a scanned text as a herp scan code. Strict: a JSON object of at most
 * {@link SCAN_CODE_MAX_BYTES} with `herp === "scan"`, `v === 1`, a `w` matching
 * {@link SCAN_CODE_WORKFLOW_PATTERN}, a `k` matching {@link SCAN_CODE_KEY_PATTERN} (not trimmed)
 * and an optional `d` of flat values (string, finite number, boolean, string array). Unknown
 * top-level keys are ignored. Anything else yields `undefined`.
 */
export function parseScanCode(raw: unknown): IScanTriggerCode | undefined {
    if (typeof raw !== "string") return undefined;
    // UTF-8 never takes fewer bytes than UTF-16 code units, so the length check is a cheap pre-filter.
    if (raw.length > SCAN_CODE_MAX_BYTES || utf8Length(raw) > SCAN_CODE_MAX_BYTES) return undefined;

    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return undefined;
    }
    if (!isRecord(value) || value.herp !== SCAN_CODE_MARKER || value.v !== SCAN_CODE_VERSION) return undefined;
    if (typeof value.w !== "string" || !SCAN_CODE_WORKFLOW_PATTERN.test(value.w)) return undefined;
    if (!isScanTriggerKey(value.k)) return undefined;
    const data = readData(value.d);
    if (data === undefined) return undefined;
    return { workflow: value.w, key: value.k, data };
}

/**
 * Write the text of a herp scan code. The keys come in the fixed order `herp, v, w, k, d`; `d`
 * keeps the payload's own order and is left out when the payload is empty. Throws when the
 * workflow hid, the key or a payload value is not allowed, or when the code would exceed
 * {@link SCAN_CODE_MAX_BYTES}, so every written code passes {@link parseScanCode}.
 */
export function buildScanTriggerCode(code: IScanTriggerCode): string {
    if (!SCAN_CODE_WORKFLOW_PATTERN.test(code.workflow)) {
        throw new Error(`Scan code: "${code.workflow}" is not a workflow hid`);
    }
    if (!isScanTriggerKey(code.key)) {
        throw new Error(`Scan code: the key must be 1–${SCAN_CODE_KEY_MAX_LENGTH} characters of A-Z, a-z, 0-9, "_", "." or "-"`);
    }
    const data = readData(code.data);
    if (data === undefined) {
        throw new Error("Scan code: the payload takes only strings, finite numbers, booleans and string lists");
    }
    const text = JSON.stringify({
        herp: SCAN_CODE_MARKER,
        v: SCAN_CODE_VERSION,
        w: code.workflow,
        k: code.key,
        ...(Object.keys(data).length > 0 ? { d: data } : {}),
    });
    const bytes = utf8Length(text);
    if (bytes > SCAN_CODE_MAX_BYTES) {
        throw new Error(`Scan code: ${bytes} bytes exceed the limit of ${SCAN_CODE_MAX_BYTES}`);
    }
    return text;
}

/**
 * Sort a scanned text: `scan` for a herp scan code ({@link parseScanCode}), `connection` for a
 * pairing code (`parseMobileConnection` with the given options), `foreign` for anything else,
 * malformed herp codes included — so a crafted text never reaches a request path.
 */
export function classifyScannedCode(raw: unknown, options: IParseMobileConnectionOptions = {}): ScannedCodeKind {
    if (parseScanCode(raw) !== undefined) return "scan";
    if (parseMobileConnection(raw, options) !== undefined) return "connection";
    return "foreign";
}
