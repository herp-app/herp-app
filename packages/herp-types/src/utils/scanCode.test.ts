import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { IScanTriggerCode } from "./scanCode.js";
import {
    SCAN_CODE_MAX_BYTES,
    buildScanTriggerCode,
    classifyScannedCode,
    isScanTriggerKey,
    parseScanCode,
} from "./scanCode.js";

/**
 * @file Unit tests of the herp scan code v1: build/parse round trip, fixed key order, omitted
 * empty payload, size cap, marker and version, malformed workflow hids, keys and payload values,
 * ignored unknown top-level keys, and the three classifications of a scanned text.
 */

const WORKFLOW = "Workflow.65f1c2d3e4f5a6b7c8d9e0f1";
const ORDER = "Content__orders__order.65f1c2d3e4f5a6b7c8d9e0aa";

function raw(value: unknown): string {
    return JSON.stringify(value);
}

function code(overrides: Partial<IScanTriggerCode> = {}): IScanTriggerCode {
    return { workflow: WORKFLOW, key: "pick", data: { order: ORDER }, ...overrides };
}

const CONNECTION = raw({
    v: 1,
    name: "herp HIS",
    token: "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde",
    local: { url: "https://herp.his/api" },
});

describe("buildScanTriggerCode", () => {
    it("writes the keys in a fixed order", () => {
        assert.equal(
            buildScanTriggerCode({ data: { order: ORDER }, key: "pick", workflow: WORKFLOW }),
            `{"herp":"scan","v":1,"w":"${WORKFLOW}","k":"pick","d":{"order":"${ORDER}"}}`,
        );
    });

    it("leaves d out when the payload is empty", () => {
        assert.equal(buildScanTriggerCode(code({ data: {} })), `{"herp":"scan","v":1,"w":"${WORKFLOW}","k":"pick"}`);
    });

    it("round trips every allowed value type", () => {
        const input = code({ data: { order: ORDER, count: 3, ratio: 0.5, urgent: false, tags: ["a", "b"], empty: [] } });
        assert.deepEqual(parseScanCode(buildScanTriggerCode(input)), input);
    });

    it("refuses a bad workflow, key, value or an oversize code", () => {
        assert.throws(() => buildScanTriggerCode(code({ workflow: "Workflow..65f1c2d3e4f5a6b7c8d9e0f1" })), /not a workflow hid/);
        assert.throws(() => buildScanTriggerCode(code({ key: "has space" })), /key must be/);
        assert.throws(() => buildScanTriggerCode(code({ data: { nested: { a: 1 } as unknown as string } })), /payload takes only/);
        assert.throws(() => buildScanTriggerCode(code({ data: { n: Number.NaN } })), /payload takes only/);
        assert.throws(() => buildScanTriggerCode(code({ data: { text: "x".repeat(SCAN_CODE_MAX_BYTES) } })), /exceed the limit/);
    });
});

describe("parseScanCode", () => {
    it("reads a code without payload as an empty payload", () => {
        assert.deepEqual(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k: "pick" })), code({ data: {} }));
    });

    it("ignores unknown top-level keys", () => {
        assert.deepEqual(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k: "pick", s: "sig", d: { order: ORDER } })), code());
    });

    it("refuses another marker, version or a non-object", () => {
        assert.equal(parseScanCode(raw({ herp: "other", v: 1, w: WORKFLOW, k: "pick" })), undefined);
        assert.equal(parseScanCode(raw({ v: 1, w: WORKFLOW, k: "pick" })), undefined);
        assert.equal(parseScanCode(raw({ herp: "scan", v: 2, w: WORKFLOW, k: "pick" })), undefined);
        assert.equal(parseScanCode(raw({ herp: "scan", v: "1", w: WORKFLOW, k: "pick" })), undefined);
        assert.equal(parseScanCode(raw([{ herp: "scan", v: 1, w: WORKFLOW, k: "pick" }])), undefined);
        assert.equal(parseScanCode("not json"), undefined);
        assert.equal(parseScanCode(undefined), undefined);
        assert.equal(parseScanCode(42), undefined);
    });

    it("refuses a malformed workflow hid", () => {
        for (const w of [
            "Workflow..65f1c2d3e4f5a6b7c8d9e0f1",
            "Workflow.65F1C2D3E4F5A6B7C8D9E0F1",
            "Workflow.65f1c2d3e4f5a6b7c8d9e0f",
            "Workflow.65f1c2d3e4f5a6b7c8d9e0f1/../x",
            "Content__orders__order.65f1c2d3e4f5a6b7c8d9e0f1",
            ` ${WORKFLOW}`,
            42,
        ]) {
            assert.equal(parseScanCode(raw({ herp: "scan", v: 1, w, k: "pick" })), undefined, String(w));
        }
    });

    it("refuses a malformed key", () => {
        for (const k of ["", " pick", "pick ", "pi/ck", "ü", "k".repeat(65), 7]) {
            assert.equal(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k })), undefined, String(k));
        }
        assert.equal(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW })), undefined);
        assert.ok(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k: "k".repeat(64) })));
        assert.ok(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k: "A-z_0.9" })));
    });

    it("refuses payload values that are not flat", () => {
        for (const d of [{ a: { b: 1 } }, { a: [1, 2] }, { a: null }, { "": "x" }, ["x"], "x"]) {
            assert.equal(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k: "pick", d })), undefined, raw(d));
        }
    });

    it("keeps a __proto__ payload name an own property", () => {
        const parsed = parseScanCode(`{"herp":"scan","v":1,"w":"${WORKFLOW}","k":"pick","d":{"__proto__":"x"}}`);
        assert.ok(parsed);
        assert.equal(Object.getPrototypeOf(parsed.data), Object.prototype);
        assert.equal(Object.getOwnPropertyDescriptor(parsed.data, "__proto__")?.value, "x");
    });

    it("refuses a code over the size cap, counted in UTF-8 bytes", () => {
        const base = raw({ herp: "scan", v: 1, w: WORKFLOW, k: "pick", d: { t: "" } });
        const fill = SCAN_CODE_MAX_BYTES - base.length;
        assert.ok(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k: "pick", d: { t: "x".repeat(fill) } })));
        assert.equal(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k: "pick", d: { t: "x".repeat(fill + 1) } })), undefined);
        // "ä" takes two bytes: half the characters already hit the cap.
        assert.equal(parseScanCode(raw({ herp: "scan", v: 1, w: WORKFLOW, k: "pick", d: { t: "ä".repeat(fill / 2 + 1) } })), undefined);
    });
});

describe("isScanTriggerKey", () => {
    it("accepts exactly the key charset and length", () => {
        assert.equal(isScanTriggerKey("pick-1.a_b"), true);
        assert.equal(isScanTriggerKey(""), false);
        assert.equal(isScanTriggerKey("a b"), false);
        assert.equal(isScanTriggerKey(undefined), false);
    });
});

describe("classifyScannedCode", () => {
    it("sorts scan, connection and foreign codes", () => {
        assert.equal(classifyScannedCode(buildScanTriggerCode(code())), "scan");
        assert.equal(classifyScannedCode(CONNECTION), "connection");
        assert.equal(classifyScannedCode("https://example.com"), "foreign");
        assert.equal(classifyScannedCode("4006381333931"), "foreign");
        assert.equal(classifyScannedCode(undefined), "foreign");
    });

    it("treats a malformed herp code as foreign", () => {
        assert.equal(classifyScannedCode(raw({ herp: "scan", v: 1, w: "Workflow.x/../../", k: "pick" })), "foreign");
        assert.equal(classifyScannedCode(raw({ herp: "scan", v: 2, w: WORKFLOW, k: "pick" })), "foreign");
    });

    it("passes the connection options on", () => {
        const http = CONNECTION.replace("https://", "http://");
        assert.equal(classifyScannedCode(http), "foreign");
        assert.equal(classifyScannedCode(http, { allowHttp: true }), "connection");
    });
});
