import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IWorkflowTaskScannerOptions, IWorkflowTaskScannerPresentation } from "herp-types";
import { MOBILE_TASK_BUTTONS_MAX, WORKFLOW_CODE_FORMATS } from "herp-types/mobile";
import { HttpError, OfflineError } from "../session/sessionClient";
import {
    SCANNER_SUBMIT_BUTTON,
    scannedCodeVerdict,
    scannerBarcodeTypes,
    scannerButtonBody,
    scannerSubmitBody,
    scannerSubmitErrorText,
    taskCustomButtons,
    taskSubmitButton,
} from "./scannerTask";

/**
 * @file Tests for scannerTask: the camera's barcode types from the task's formats, taking or
 * skipping a read code (format, full-match pattern, the iOS-stripped leading zero of UPC-A / EAN-13), the submit body, the
 * renderer-neutral custom buttons with their submit body, the standard submit button a native view
 * draws, and the inline error text.
 */

function scanner(options: IWorkflowTaskScannerOptions = {}, field = "code"): IWorkflowTaskScannerPresentation {
    return { renderer: "scanner", field, options };
}

describe("scannerBarcodeTypes", () => {
    it("looks for every format when the task names none", () => {
        assert.deepEqual(scannerBarcodeTypes(scanner()), [...WORKFLOW_CODE_FORMATS]);
        assert.deepEqual(scannerBarcodeTypes(scanner({ formats: [] })), [...WORKFLOW_CODE_FORMATS]);
    });

    it("looks only for the task's formats", () => {
        assert.deepEqual(scannerBarcodeTypes(scanner({ formats: ["ean13", "qr"] })), ["ean13", "qr"]);
    });
});

describe("scannedCodeVerdict", () => {
    it("takes any code with its format when the task has no hints", () => {
        assert.deepEqual(scannedCodeVerdict(scanner(), { data: "LOT-42", type: "qr" }), { kind: "take", taken: { code: "LOT-42", format: "qr" } });
    });

    it("takes a code of an unknown reported type without a format", () => {
        assert.deepEqual(scannedCodeVerdict(scanner(), { data: "X", type: "unknown" }), { kind: "take", taken: { code: "X" } });
    });

    it("skips an empty code", () => {
        assert.deepEqual(scannedCodeVerdict(scanner(), { data: "", type: "qr" }), { kind: "skip", reason: "empty" });
    });

    it("skips a code of another format than the task asks for", () => {
        const ean = scanner({ formats: ["ean13"] });
        assert.deepEqual(scannedCodeVerdict(ean, { data: "4006381333931", type: "ean13" }), { kind: "take", taken: { code: "4006381333931", format: "ean13" } });
        assert.deepEqual(scannedCodeVerdict(ean, { data: "4006381333931", type: "qr" }), { kind: "skip", reason: "format" });
        assert.deepEqual(scannedCodeVerdict(ean, { data: "4006381333931", type: "unknown" }), { kind: "skip", reason: "format" });
    });

    it("reads the iOS-stripped EAN-13 (12 digits, type ean13) as UPC-A when UPC-A is asked for", () => {
        const upc = scanner({ formats: ["upc_a"] });
        assert.deepEqual(scannedCodeVerdict(upc, { data: "036000291452", type: "ean13" }), { kind: "take", taken: { code: "036000291452", format: "upc_a" } });
        assert.deepEqual(scannedCodeVerdict(upc, { data: "036000291452", type: "upc_a" }), { kind: "take", taken: { code: "036000291452", format: "upc_a" } });
        assert.deepEqual(scannedCodeVerdict(upc, { data: "4006381333931", type: "ean13" }), { kind: "skip", reason: "format" });
        const both = scanner({ formats: ["upc_a", "ean13"] });
        assert.deepEqual(scannedCodeVerdict(both, { data: "036000291452", type: "ean13" }), { kind: "take", taken: { code: "036000291452", format: "upc_a" } });
        assert.deepEqual(scannedCodeVerdict(both, { data: "4006381333931", type: "ean13" }), { kind: "take", taken: { code: "4006381333931", format: "ean13" } });
    });

    it("reads the iOS-stripped EAN-13 as UPC-A when the task names no formats", () => {
        assert.deepEqual(scannedCodeVerdict(scanner(), { data: "036000291452", type: "ean13" }), { kind: "take", taken: { code: "036000291452", format: "upc_a" } });
    });

    it("restores the stripped zero when the task asks only for EAN-13", () => {
        const ean = scanner({ formats: ["ean13"] });
        assert.deepEqual(scannedCodeVerdict(ean, { data: "036000291452", type: "ean13" }), { kind: "take", taken: { code: "0036000291452", format: "ean13" } });
        assert.equal(scannedCodeVerdict(scanner({ formats: ["ean13"], pattern: "\\d{13}" }), { data: "036000291452", type: "ean13" }).kind, "take");
        // Android reports the full 13 digits: unchanged.
        assert.deepEqual(scannedCodeVerdict(ean, { data: "0036000291452", type: "ean13" }), { kind: "take", taken: { code: "0036000291452", format: "ean13" } });
        assert.deepEqual(scannedCodeVerdict(scanner({ formats: ["qr"] }), { data: "036000291452", type: "ean13" }), { kind: "skip", reason: "format" });
    });

    it("takes only a code matching the pattern in full", () => {
        const lot = scanner({ pattern: "(?:LOT|SN)\\d{4,8}" });
        assert.equal(scannedCodeVerdict(lot, { data: "LOT12345", type: "code128" }).kind, "take");
        assert.deepEqual(scannedCodeVerdict(lot, { data: "xLOT12345", type: "code128" }), { kind: "skip", reason: "pattern" });
        assert.deepEqual(scannedCodeVerdict(lot, { data: "LOT12345x", type: "code128" }), { kind: "skip", reason: "pattern" });
        assert.deepEqual(scannedCodeVerdict(lot, { data: "LOT|SN", type: "code128" }), { kind: "skip", reason: "pattern" });
    });

    it("checks the pattern against the normalised UPC-A code", () => {
        const upc = scanner({ formats: ["upc_a"], pattern: "\\d{12}" });
        assert.equal(scannedCodeVerdict(upc, { data: "036000291452", type: "ean13" }).kind, "take");
    });

    it("ignores an unusable pattern: it is a hint, never a gate", () => {
        assert.equal(scannedCodeVerdict(scanner({ pattern: "(a+)+" }), { data: "b", type: "qr" }).kind, "take");
        assert.equal(scannedCodeVerdict(scanner({ pattern: "[" }), { data: "b", type: "qr" }).kind, "take");
    });
});

describe("scannerSubmitBody", () => {
    it("writes the code to the field and the format to the format field, with the standard submit", () => {
        const body = scannerSubmitBody(scanner({ formatField: "format" }), { code: "LOT1", format: "qr" });
        assert.deepEqual(body, { values: { code: "LOT1", format: "qr" }, button: "submit" });
        assert.equal(SCANNER_SUBMIT_BUTTON, "submit");
    });

    it("leaves the format out without a format field or a known format", () => {
        assert.deepEqual(scannerSubmitBody(scanner(), { code: "LOT1", format: "qr" }).values, { code: "LOT1" });
        assert.deepEqual(scannerSubmitBody(scanner({ formatField: "format" }), { code: "LOT1" }).values, { code: "LOT1" });
    });

    it("never lets the format overwrite the code", () => {
        assert.deepEqual(scannerSubmitBody(scanner({ formatField: "sku" }, "sku"), { code: "A1", format: "qr" }).values, { sku: "A1" });
    });
});

describe("taskCustomButtons", () => {
    it("takes every custom button that completes without values, in order", () => {
        const buttons = taskCustomButtons([
            { key: "submit", submit: true },
            { key: "none", label: "No code", submit: false, color: "warning", icon: "block" },
            { key: "later", submit: false },
        ]);
        assert.deepEqual(buttons, [
            { key: "none", label: "No code", color: "warning", icon: "block" },
            { key: "later", label: "later" },
        ]);
    });

    it("leaves out the standard submit, submitting buttons, duplicates and junk", () => {
        assert.deepEqual(taskCustomButtons(undefined), []);
        assert.deepEqual(taskCustomButtons({ key: "x" }), []);
        assert.deepEqual(taskCustomButtons([
            null,
            "x",
            { key: "submit", submit: false },
            { key: "save", submit: true },
            { key: "plain" },
            { key: "", submit: false },
            { key: "bad\nkey", submit: false },
            { key: "a", submit: false, label: "  " },
            { key: "a", submit: false, label: "Again" },
        ]), [{ key: "a", label: "a" }]);
    });

    it("shapes labels, colours and icons for the bar contract and caps the count", () => {
        const [shaped] = taskCustomButtons([{ key: "k", label: " No\n code ", submit: false, color: "magenta", icon: "Not An Icon" }]);
        assert.deepEqual(shaped, { key: "k", label: "No code" });
        const many = Array.from({ length: 12 }, (_value, index) => ({ key: `b${index}`, submit: false }));
        assert.equal(taskCustomButtons(many).length, MOBILE_TASK_BUTTONS_MAX);
    });

    it("completes the task with the button and no values", () => {
        assert.deepEqual(scannerButtonBody("none"), { values: {}, button: "none" });
    });
});

describe("taskSubmitButton", () => {
    it("draws the configured standard button as the main action", () => {
        assert.deepEqual(taskSubmitButton([
            { key: "none", label: "No photo", submit: false },
            { key: "submit", label: "Hand over photos", submit: true, color: "success", icon: "send" },
        ]), { key: "submit", label: "Hand over photos", color: "success", icon: "send", primary: true });
    });

    it("falls back to a plain Submit without a usable entry or label", () => {
        const plain = { key: "submit", label: "Submit", primary: true };
        assert.deepEqual(taskSubmitButton(undefined), plain);
        assert.deepEqual(taskSubmitButton([null, "submit", { key: "other", label: "Other" }]), plain);
        assert.deepEqual(taskSubmitButton([{ key: "submit", label: "  " }]), plain);
        assert.deepEqual(taskSubmitButton([{ key: "submit", label: "Send", color: "magenta" }]), { key: "submit", label: "Send", primary: true });
    });
});

describe("scannerSubmitErrorText", () => {
    it("shows the server's message, offline and anything else", () => {
        assert.equal(scannerSubmitErrorText(new HttpError(400, "code: is required")), "code: is required");
        assert.equal(scannerSubmitErrorText(new OfflineError()), "Server not reachable");
        assert.equal(scannerSubmitErrorText(new Error("boom")), "The code could not be sent");
    });
});
