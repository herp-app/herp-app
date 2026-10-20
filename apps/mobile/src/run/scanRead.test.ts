import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildScanTriggerCode } from "herp-types/mobile";
import {
    CONNECT_HINT_FOREIGN,
    CONNECT_HINT_SCAN_CODE,
    SCAN_HINT_CONNECTION,
    SCAN_HINT_FOREIGN,
    connectScanRead,
    triggerScanRead,
} from "./scanRead";

/**
 * @file Tests for scanRead: the home scan button starts a herp scan code and hints at pairing and
 * foreign codes (malformed herp codes and URLs included, the http rule of pairing codes follows
 * `allowHttp`); the scan-to-connect screen pairs with a connection code and answers a herp scan
 * code with "Connect first".
 */

const WORKFLOW = "Workflow.0123456789abcdef01234567";
const SCAN = buildScanTriggerCode({ workflow: WORKFLOW, key: "pick", data: { order: "Content__orders__order.0123456789abcdef01234567", qty: 2 } });
const connection = (url: string) => JSON.stringify({ v: 1, name: "herp HIS", token: "C".repeat(43), local: { url } });

describe("triggerScanRead", () => {
    it("starts a herp scan code with its workflow, key and payload", () => {
        assert.deepEqual(triggerScanRead(SCAN), {
            kind: "start",
            code: { workflow: WORKFLOW, key: "pick", data: { order: "Content__orders__order.0123456789abcdef01234567", qty: 2 } },
        });
    });

    it("starts a code without payload with empty data", () => {
        const read = triggerScanRead(buildScanTriggerCode({ workflow: WORKFLOW, key: "k", data: {} }));
        assert.deepEqual(read, { kind: "start", code: { workflow: WORKFLOW, key: "k", data: {} } });
    });

    it("hints at a pairing code", () => {
        assert.deepEqual(triggerScanRead(connection("https://herp.example.com/api")), { kind: "hint", text: SCAN_HINT_CONNECTION });
    });

    it("counts an http pairing code as a connection code only where http is allowed", () => {
        const dev = connection("http://192.168.0.15:3000/api");
        assert.deepEqual(triggerScanRead(dev, { allowHttp: true }), { kind: "hint", text: SCAN_HINT_CONNECTION });
        assert.deepEqual(triggerScanRead(dev), { kind: "hint", text: SCAN_HINT_FOREIGN });
    });

    it("hints at foreign and malformed codes and never treats a URL as anything else", () => {
        for (const raw of [
            "https://evil.example.com/start",
            "4006381333931",
            "",
            JSON.stringify({ herp: "scan", v: 2, w: WORKFLOW, k: "pick" }),
            JSON.stringify({ herp: "scan", v: 1, w: "Workflow.../../users", k: "pick" }),
            JSON.stringify({ herp: "scan", v: 1, w: WORKFLOW, k: " pick" }),
            JSON.stringify({ herp: "scan", v: 1, w: WORKFLOW, k: "pick", d: { nested: { a: 1 } } }),
        ]) {
            assert.deepEqual(triggerScanRead(raw), { kind: "hint", text: SCAN_HINT_FOREIGN }, raw);
        }
    });
});

describe("connectScanRead", () => {
    it("pairs with a connection code", () => {
        const read = connectScanRead(connection("https://herp.example.com/api"));
        assert.equal(read.kind, "connect");
        if (read.kind === "connect") assert.equal(read.target.apiBase, "https://herp.example.com/api");
    });

    it("tells a herp scan code to connect first", () => {
        assert.deepEqual(connectScanRead(SCAN), { kind: "refuse", text: CONNECT_HINT_SCAN_CODE });
    });

    it("refuses anything else as not a connection code", () => {
        assert.deepEqual(connectScanRead("https://example.com"), { kind: "refuse", text: CONNECT_HINT_FOREIGN });
        assert.deepEqual(connectScanRead(connection("http://192.168.0.15:3000/api")), { kind: "refuse", text: CONNECT_HINT_FOREIGN });
        assert.equal(connectScanRead(connection("http://192.168.0.15:3000/api"), { allowHttp: true }).kind, "connect");
    });
});
