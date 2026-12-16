import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    MOBILE_BRIDGE_MAX_MESSAGE_BYTES,
    MOBILE_TASK_BUTTON_MAX_KEY_LENGTH,
    MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH,
    MOBILE_TASK_BUTTONS_MAX,
    MOBILE_VIEWPORT_MAX_BOTTOM_INSET,
    parseMobilePageMessage,
    parseMobileShellMessage,
    toMobileTaskButton,
} from "./mobileBridge.js";
import type { MobilePageMessage, MobileShellMessage } from "../IMobileBridge.js";

/**
 * @file Tests of the phone bridge parsers: every message type round-trips, malformed or unknown
 * messages are refused, unknown fields are dropped; the task button bar messages and
 * `toMobileTaskButton` keep within their limits.
 */

const SESSION = "0123456789abcdef0123456789abcdef";
const TASK = "Content__system__workflowTasks.aaaaaaaaaaaaaaaaaaaaaaaa";
const CONTENT = "Content__bundle__orders.bbbbbbbbbbbbbbbbbbbbbbbb";
const DISPLAY = "Display.cccccccccccccccccccccccc";

const shellMessages: MobileShellMessage[] = [
    { v: 1, type: "init", session: SESSION, token: "jwt", expiresIn: 300, tenant: "Tenant.dddddddddddddddddddddddd", screen: { kind: "task", taskHid: TASK }, features: ["capture"] },
    { v: 1, type: "init", session: SESSION, token: "jwt", expiresIn: 0.5, screen: { kind: "display", contentHid: CONTENT, displayHid: DISPLAY }, features: [] },
    { v: 1, type: "init", session: SESSION, token: "jwt", expiresIn: 60, screen: { kind: "display", contentHid: CONTENT }, features: [] },
    { v: 1, type: "token", session: SESSION, requestId: "r1", token: "jwt2", expiresIn: 120 },
    { v: 1, type: "tokenUnavailable", session: SESSION, requestId: "r1", reason: "offline" },
    { v: 1, type: "tokenUnavailable", session: SESSION, requestId: "r2", reason: "sessionEnded" },
    { v: 1, type: "resume", session: SESSION },
    { v: 1, type: "back", session: SESSION },
    { v: 1, type: "pressButton", session: SESSION, key: "submit" },
    { v: 1, type: "pressButton", session: SESSION, key: "Reject offer (ä)" },
    { v: 1, type: "viewport", session: SESSION, bottomInset: 0 },
    { v: 1, type: "viewport", session: SESSION, bottomInset: 92.5 },
];

const pageMessages: MobilePageMessage[] = [
    { v: 1, type: "ready", screens: ["task", "display"], features: ["navigate"] },
    { v: 1, type: "loaded", session: SESSION, title: "Approve offer" },
    { v: 1, type: "loaded", session: SESSION },
    { v: 1, type: "requestToken", session: SESSION, requestId: "r1" },
    { v: 1, type: "submitted", session: SESSION, taskHid: TASK, button: "approve" },
    { v: 1, type: "navigate", session: SESSION, screen: { kind: "display", contentHid: CONTENT } },
    { v: 1, type: "openExternal", session: SESSION, url: "https://example.com/a?b=c" },
    { v: 1, type: "close", session: SESSION },
    { v: 1, type: "jobFired", session: SESSION, jobId: "6512bd43d9caa6e02c990b0e" },
    { v: 1, type: "error", session: SESSION, code: "bootFailed", message: "boom" },
    { v: 1, type: "error", code: "reloadRequired" },
    {
        v: 1, type: "taskButtons", session: SESSION, busy: false, buttons: [
            { key: "reject", label: "Reject", color: "error", icon: "thumb_down" },
            { key: "submit", label: "Save", primary: true },
        ],
    },
    { v: 1, type: "taskButtons", session: SESSION, busy: true, buttons: [{ key: "submit", label: "OK", color: "success", primary: true }] },
    { v: 1, type: "taskButtons", session: SESSION, busy: false, buttons: [] },
];

describe("parseMobileShellMessage", () => {
    it("accepts every message type as object and as JSON string", () => {
        for (const message of shellMessages) {
            assert.deepEqual(parseMobileShellMessage(message), message, message.type);
            assert.deepEqual(parseMobileShellMessage(JSON.stringify(message)), message, message.type);
        }
    });

    it("refuses a wrong version, an unknown type and non-objects", () => {
        assert.equal(parseMobileShellMessage({ v: 2, type: "resume", session: SESSION }), undefined);
        assert.equal(parseMobileShellMessage({ type: "resume", session: SESSION }), undefined);
        assert.equal(parseMobileShellMessage({ v: "1", type: "resume", session: SESSION }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "capture", session: SESSION }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "ready", screens: [], features: [] }), undefined);
        assert.equal(parseMobileShellMessage(null), undefined);
        assert.equal(parseMobileShellMessage(42), undefined);
        assert.equal(parseMobileShellMessage([]), undefined);
        assert.equal(parseMobileShellMessage("{not json"), undefined);
        assert.equal(parseMobileShellMessage("[1]"), undefined);
    });

    it("refuses a missing or invalid session", () => {
        assert.equal(parseMobileShellMessage({ v: 1, type: "resume" }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "back", session: "" }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "back", session: 7 }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "back", session: "x".repeat(257) }), undefined);
    });

    it("refuses non-hid screen ids", () => {
        const init = { v: 1, type: "init", session: SESSION, token: "jwt", expiresIn: 300, features: [] };
        assert.equal(parseMobileShellMessage({ ...init, screen: { kind: "task", taskHid: "abc" } }), undefined);
        assert.equal(parseMobileShellMessage({ ...init, screen: { kind: "task", taskHid: "Task.AAAAAAAAAAAAAAAAAAAAAAAA" } }), undefined);
        assert.equal(parseMobileShellMessage({ ...init, screen: { kind: "display", contentHid: "1.2.3" } }), undefined);
        assert.equal(parseMobileShellMessage({ ...init, screen: { kind: "display", contentHid: CONTENT, displayHid: "x" } }), undefined);
        assert.equal(parseMobileShellMessage({ ...init, screen: { kind: "list", contentHid: CONTENT } }), undefined);
        assert.equal(parseMobileShellMessage({ ...init }), undefined);
    });

    it("refuses an invalid expiresIn", () => {
        for (const expiresIn of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "300", null, undefined]) {
            assert.equal(parseMobileShellMessage({ v: 1, type: "token", session: SESSION, requestId: "r1", token: "jwt", expiresIn }), undefined, String(expiresIn));
        }
        // JSON turns Infinity into null, which must fail as well.
        assert.equal(parseMobileShellMessage(JSON.stringify({ v: 1, type: "token", session: SESSION, requestId: "r1", token: "jwt", expiresIn: Number.POSITIVE_INFINITY })), undefined);
    });

    it("refuses missing tokens, request ids and unknown reasons", () => {
        assert.equal(parseMobileShellMessage({ v: 1, type: "token", session: SESSION, requestId: "r1", token: "", expiresIn: 10 }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "token", session: SESSION, token: "jwt", expiresIn: 10 }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "tokenUnavailable", session: SESSION, requestId: "r1", reason: "denied" }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "init", session: SESSION, token: "jwt", expiresIn: 10, screen: { kind: "task", taskHid: TASK }, features: [1] }), undefined);
        assert.equal(parseMobileShellMessage({ v: 1, type: "init", session: SESSION, token: "jwt", expiresIn: 10, screen: { kind: "task", taskHid: TASK }, features: [], tenant: "" }), undefined);
    });

    it("drops unknown fields, also inside the screen", () => {
        const parsed = parseMobileShellMessage({
            v: 1, type: "init", session: SESSION, token: "jwt", expiresIn: 300, extra: "x", __proto__: { polluted: true },
            screen: { kind: "task", taskHid: TASK, contentHid: CONTENT }, features: [],
        });
        assert.deepEqual(parsed, { v: 1, type: "init", session: SESSION, token: "jwt", expiresIn: 300, screen: { kind: "task", taskHid: TASK }, features: [] });
        assert.deepEqual(parseMobileShellMessage({ v: 1, type: "resume", session: SESSION, token: "leak" }), { v: 1, type: "resume", session: SESSION });
    });

    it("refuses JSON strings over 64 KB", () => {
        const base = { v: 1, type: "resume", session: SESSION, pad: "" };
        const overhead = JSON.stringify(base).length;
        const fits = JSON.stringify({ ...base, pad: "x".repeat(MOBILE_BRIDGE_MAX_MESSAGE_BYTES - overhead) });
        assert.equal(fits.length, MOBILE_BRIDGE_MAX_MESSAGE_BYTES);
        assert.deepEqual(parseMobileShellMessage(fits), { v: 1, type: "resume", session: SESSION });
        assert.equal(parseMobileShellMessage(JSON.stringify({ ...base, pad: "x".repeat(MOBILE_BRIDGE_MAX_MESSAGE_BYTES) })), undefined);
        // Measured in UTF-8 bytes: multi-byte characters count more than once.
        assert.equal(parseMobileShellMessage(JSON.stringify({ ...base, pad: "ä".repeat(MOBILE_BRIDGE_MAX_MESSAGE_BYTES / 2) })), undefined);
    });
});

describe("parseMobilePageMessage", () => {
    it("accepts every message type as object and as JSON string", () => {
        for (const message of pageMessages) {
            assert.deepEqual(parseMobilePageMessage(message), message, message.type);
            assert.deepEqual(parseMobilePageMessage(JSON.stringify(message)), message, message.type);
        }
    });

    it("refuses a wrong version and an unknown type", () => {
        assert.equal(parseMobilePageMessage({ v: 0, type: "close", session: SESSION }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "init", session: SESSION }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "capture", session: SESSION }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, session: SESSION }), undefined);
    });

    it("refuses a missing session except on ready and error", () => {
        for (const type of ["loaded", "requestToken", "submitted", "navigate", "openExternal", "close", "jobFired"]) {
            assert.equal(parseMobilePageMessage({ v: 1, type, requestId: "r1", taskHid: TASK, button: "ok", screen: { kind: "task", taskHid: TASK }, url: "https://example.com", jobId: "job-1" }), undefined, type);
        }
        assert.equal(parseMobilePageMessage({ v: 1, type: "error", session: "", code: "bootFailed" }), undefined);
    });

    it("refuses non-hid ids", () => {
        assert.equal(parseMobilePageMessage({ v: 1, type: "submitted", session: SESSION, taskHid: "task-1", button: "ok" }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "navigate", session: SESSION, screen: { kind: "display", contentHid: "Content.123" } }), undefined);
    });

    it("refuses invalid fields", () => {
        assert.equal(parseMobilePageMessage({ v: 1, type: "submitted", session: SESSION, taskHid: TASK, button: "" }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "loaded", session: SESSION, title: 5 }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "error", code: "crashed" }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "ready", screens: "task", features: [] }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "ready", screens: [], features: [true] }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "ready", screens: [] }), undefined);
    });

    it("drops unknown fields and unknown screen kinds", () => {
        assert.deepEqual(parseMobilePageMessage({ v: 1, type: "ready", screens: ["task", "capture"], features: [], token: "x" }), { v: 1, type: "ready", screens: ["task"], features: [] });
        assert.deepEqual(parseMobilePageMessage({ v: 1, type: "close", session: SESSION, url: "https://example.com" }), { v: 1, type: "close", session: SESSION });
        assert.deepEqual(
            parseMobilePageMessage({ v: 1, type: "navigate", session: SESSION, screen: { kind: "display", contentHid: CONTENT, taskHid: TASK, extra: 1 } }),
            { v: 1, type: "navigate", session: SESSION, screen: { kind: "display", contentHid: CONTENT } },
        );
    });

    it("allows only http, https, tel and mailto for openExternal", () => {
        for (const url of ["http://example.com", "https://example.com/x", "tel:+49123456", "mailto:info@example.com", "HTTPS://EXAMPLE.COM"]) {
            assert.equal(parseMobilePageMessage({ v: 1, type: "openExternal", session: SESSION, url })?.type, "openExternal", url);
        }
        for (const url of ["javascript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd", "intent://x#Intent;end", "ftp://example.com", "sms:123", "//example.com", "/relative", "not a url", "", 5]) {
            assert.equal(parseMobilePageMessage({ v: 1, type: "openExternal", session: SESSION, url }), undefined, String(url));
        }
    });

    it("refuses a jobFired without a usable job id and drops its unknown fields", () => {
        for (const jobId of [undefined, "", 5, null, { id: "x" }, "x".repeat(257)]) {
            assert.equal(parseMobilePageMessage({ v: 1, type: "jobFired", session: SESSION, jobId }), undefined, String(jobId));
        }
        assert.deepEqual(
            parseMobilePageMessage({ v: 1, type: "jobFired", session: SESSION, jobId: "job-1", taskHid: TASK }),
            { v: 1, type: "jobFired", session: SESSION, jobId: "job-1" },
        );
    });

    it("refuses JSON strings over 64 KB", () => {
        assert.equal(parseMobilePageMessage(JSON.stringify({ v: 1, type: "close", session: SESSION, pad: "x".repeat(MOBILE_BRIDGE_MAX_MESSAGE_BYTES) })), undefined);
    });
});

describe("task button bar messages", () => {
    const taskButtons = (buttons: unknown, busy: unknown = false) => parseMobilePageMessage({ v: 1, type: "taskButtons", session: SESSION, buttons, busy });

    it("requires a session and a boolean busy", () => {
        assert.equal(parseMobilePageMessage({ v: 1, type: "taskButtons", buttons: [], busy: false }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "taskButtons", session: SESSION, buttons: [] }), undefined);
        for (const busy of [null, 0, "false"]) {
            assert.equal(taskButtons([], busy), undefined, String(busy));
        }
    });

    it("refuses a non-list, more than the maximum and duplicate keys", () => {
        assert.equal(taskButtons({ key: "submit", label: "Save" }), undefined);
        const many = Array.from({ length: MOBILE_TASK_BUTTONS_MAX + 1 }, (_, i) => ({ key: `b${i}`, label: `B${i}` }));
        assert.equal(taskButtons(many.slice(0, MOBILE_TASK_BUTTONS_MAX))?.type, "taskButtons");
        assert.equal(taskButtons(many), undefined);
        assert.equal(taskButtons([{ key: "a", label: "A" }, { key: "a", label: "B" }]), undefined);
    });

    it("refuses the whole message for one invalid button", () => {
        const invalid: unknown[] = [
            null,
            "submit",
            { label: "Save" },
            { key: "", label: "Save" },
            { key: "x".repeat(MOBILE_TASK_BUTTON_MAX_KEY_LENGTH + 1), label: "Save" },
            { key: "a\nb", label: "Save" },
            { key: "submit" },
            { key: "submit", label: "" },
            { key: "submit", label: "   " },
            { key: "submit", label: "Two\nlines" },
            { key: "submit", label: "x".repeat(MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH + 1) },
            { key: "submit", label: "Save", color: "purple" },
            { key: "submit", label: "Save", color: "" },
            { key: "submit", label: "Save", icon: "Check" },
            { key: "submit", label: "Save", icon: "<svg/>" },
            { key: "submit", label: "Save", icon: "" },
            { key: "submit", label: "Save", primary: "yes" },
            { key: "submit", label: "Save", primary: 1 },
        ];
        for (const button of invalid) {
            assert.equal(taskButtons([{ key: "ok", label: "OK" }, button]), undefined, JSON.stringify(button));
        }
    });

    it("accepts the limits and drops unknown fields and primary: false", () => {
        const key = "k".repeat(MOBILE_TASK_BUTTON_MAX_KEY_LENGTH);
        const label = "l".repeat(MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH);
        assert.deepEqual(
            taskButtons([{ key, label, primary: false, submit: false, onPress: "x" }], true),
            { v: 1, type: "taskButtons", session: SESSION, busy: true, buttons: [{ key, label }] },
        );
    });

    it("validates pressButton keys", () => {
        for (const key of [undefined, "", 5, "a\u0000", "x".repeat(MOBILE_TASK_BUTTON_MAX_KEY_LENGTH + 1)]) {
            assert.equal(parseMobileShellMessage({ v: 1, type: "pressButton", session: SESSION, key }), undefined, String(key));
        }
        assert.equal(parseMobileShellMessage({ v: 1, type: "pressButton", key: "submit" }), undefined);
        assert.deepEqual(parseMobileShellMessage({ v: 1, type: "pressButton", session: SESSION, key: "submit", label: "x" }), { v: 1, type: "pressButton", session: SESSION, key: "submit" });
    });

    it("validates the viewport inset", () => {
        for (const bottomInset of [undefined, -1, Number.NaN, Number.POSITIVE_INFINITY, MOBILE_VIEWPORT_MAX_BOTTOM_INSET + 1, "80", null]) {
            assert.equal(parseMobileShellMessage({ v: 1, type: "viewport", session: SESSION, bottomInset }), undefined, String(bottomInset));
        }
        assert.deepEqual(
            parseMobileShellMessage({ v: 1, type: "viewport", session: SESSION, bottomInset: MOBILE_VIEWPORT_MAX_BOTTOM_INSET, top: 3 }),
            { v: 1, type: "viewport", session: SESSION, bottomInset: MOBILE_VIEWPORT_MAX_BOTTOM_INSET },
        );
    });

    it("keeps the new types on their side of the bridge", () => {
        assert.equal(parseMobileShellMessage({ v: 1, type: "taskButtons", session: SESSION, buttons: [], busy: false }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "pressButton", session: SESSION, key: "submit" }), undefined);
        assert.equal(parseMobilePageMessage({ v: 1, type: "viewport", session: SESSION, bottomInset: 0 }), undefined);
    });
});

describe("toMobileTaskButton", () => {
    it("keeps a valid button and drops an unknown colour or a non-Material icon", () => {
        assert.deepEqual(
            toMobileTaskButton({ key: "submit", label: "Save", color: "success", icon: "check_circle", primary: true }),
            { key: "submit", label: "Save", color: "success", icon: "check_circle", primary: true },
        );
        assert.deepEqual(toMobileTaskButton({ key: "x", label: "X", color: "#ff0000", icon: "Check Circle", primary: false }), { key: "x", label: "X" });
    });

    it("collapses whitespace and control characters in the label and cuts it with an ellipsis", () => {
        assert.equal(toMobileTaskButton({ key: "x", label: "  Approve\n\tthe   offer " })?.label, "Approve the offer");
        const cut = toMobileTaskButton({ key: "x", label: "y".repeat(200) })?.label ?? "";
        assert.equal(cut.length, MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH);
        assert.ok(cut.endsWith("\u2026"));
        // A surrogate pair straddling the cut is dropped whole.
        const emoji = toMobileTaskButton({ key: "x", label: `${"y".repeat(MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH - 2)}\u{1F600}tail` })?.label ?? "";
        assert.equal(emoji, `${"y".repeat(MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH - 2)}\u2026`);
    });

    it("refuses an unusable key or a blank label", () => {
        assert.equal(toMobileTaskButton({ key: "", label: "Save" }), undefined);
        assert.equal(toMobileTaskButton({ key: "a\rb", label: "Save" }), undefined);
        assert.equal(toMobileTaskButton({ key: "x".repeat(MOBILE_TASK_BUTTON_MAX_KEY_LENGTH + 1), label: "Save" }), undefined);
        assert.equal(toMobileTaskButton({ key: "submit", label: " \n " }), undefined);
    });

    it("always yields what the page parser accepts", () => {
        const labels = ["Save", "y".repeat(500), "a\u0085b", `${"y".repeat(78)}\u{1F600}`, "\u00a0x\u2028y"];
        for (const label of labels) {
            const button = toMobileTaskButton({ key: "k", label, color: "info", icon: "send" });
            assert.ok(button, label);
            assert.deepEqual(parseMobilePageMessage({ v: 1, type: "taskButtons", session: SESSION, buttons: [button], busy: false })?.type, "taskButtons", label);
        }
    });
});
