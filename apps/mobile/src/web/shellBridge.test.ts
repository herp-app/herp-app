import assert from "node:assert/strict";
import { describe, it } from "node:test";
import vm from "node:vm";
import type { MobileShellMessage } from "herp-types/mobile";
import {
    LOADED_TIMEOUT_MS,
    PRESS_ANSWER_TIMEOUT_MS,
    READY_TIMEOUT_MS,
    buildReplyScript,
    createShellBridge,
    decideNavigation,
    decideOpenWindow,
    normalizeBottomInset,
    type IShellBridge,
    type ShellEffect,
    type ShellPlatform,
    type TokenRequest,
} from "./shellBridge";

/**
 * @file Tests for shellBridge: message acceptance per platform (jobFired included), page sessions and nonces, token
 * replies, page errors, back/resume, timers, the top URL check, buildReplyScript escaping and
 * the decideNavigation/decideOpenWindow gate, the task bar (page buttons, presses, the press
 * answer guard) and the viewport inset.
 */

const ORIGIN = "https://herp.his";
const PAGE = "https://herp.his/mobile.html";
const TASK = "WorkflowTask.aaaaaaaaaaaaaaaaaaaaaaaa";
const CONTENT = "Content__crm__customer.bbbbbbbbbbbbbbbbbbbbbbbb";

// ── Helpers ────────────────────────────────────────────────────────────

function counterBytes() {
    let next = 0;
    return (length: number) => {
        next += 1;
        return Uint8Array.from({ length }, (_v, index) => (next * 16 + index) & 0xff);
    };
}

function makeBridge(platform: ShellPlatform = "ios", tenant?: string): IShellBridge {
    return createShellBridge({ origin: ORIGIN, pageUrl: PAGE, platform, randomBytes: counterBytes(), ...(tenant ? { tenant } : {}) });
}

function msg(body: Record<string, unknown>): string {
    return JSON.stringify({ v: 1, ...body });
}

function ready(screens: string[] = ["task", "display"]): string {
    return msg({ type: "ready", screens, features: [] });
}

function of<T extends ShellEffect["type"]>(effects: ShellEffect[], type: T): Array<Extract<ShellEffect, { type: T }>> {
    return effects.filter((effect): effect is Extract<ShellEffect, { type: T }> => effect.type === type);
}

function needToken(effects: ShellEffect[]): TokenRequest {
    const [request] = of(effects, "needToken");
    assert.ok(request, `expected needToken in ${JSON.stringify(effects)}`);
    return request.request;
}

/** Runs an injected script in a sandbox standing in for the WebView document. */
function evaluate(script: string, location: { origin: string; pathname: string } = { origin: ORIGIN, pathname: "/mobile.html" }): unknown[] {
    const received: unknown[] = [];
    const sandbox: Record<string, unknown> = { location, herpMobileBridge: { receive: (raw: unknown) => received.push(raw) } };
    sandbox.window = sandbox;
    const result = vm.runInNewContext(script, sandbox);
    assert.equal(result, true);
    return received;
}

/** The shell messages an inject effect carries, as the page would read them. */
function injected(effects: ShellEffect[]): MobileShellMessage[] {
    return of(effects, "inject").flatMap((effect) => evaluate(effect.script).map((raw) => {
        assert.equal(typeof raw, "string");
        return JSON.parse(raw as string) as MobileShellMessage;
    }));
}

/** start → ready → task screen → init delivered. Returns the bridge and the session nonce. */
function initialized(platform: ShellPlatform = "ios") {
    const bridge = makeBridge(platform, "Tenant.cccccccccccccccccccccccc");
    bridge.start();
    bridge.handleMessage({ url: PAGE, data: ready() });
    const request = needToken(bridge.setScreen({ kind: "task", taskHid: TASK }));
    const effects = bridge.deliverToken(request, { ok: true, token: "tok-1", expiresIn: 179.6 });
    const [init] = injected(effects);
    assert.ok(init && init.type === "init");
    return { bridge, nonce: init.session, effects, init };
}

// ── Message acceptance ─────────────────────────────────────────────────

describe("message acceptance", () => {
    it("iOS: only <origin>/mobile.html", () => {
        for (const [url, accepted] of [
            [PAGE, true],
            [`${PAGE}#section`, true],
            [`${ORIGIN}/`, false],
            [`${ORIGIN}/apps/x/ui`, false],
            ["http://herp.his/mobile.html", false],
            ["https://herp.his.evil/mobile.html", false],
            ["https://herp.his:8443/mobile.html", false],
            ["https://evil.example/mobile.html", false],
            ["about:blank", false],
            ["not a url", false],
        ] as Array<[string, boolean]>) {
            const bridge = makeBridge("ios");
            bridge.start();
            const effects = bridge.handleMessage({ url, data: ready() });
            assert.equal(of(effects, "sessionStarted").length, accepted ? 1 : 0, url);
        }
    });

    it("Android: the frame origin is enough (it reports no path)", () => {
        for (const [url, accepted] of [
            [ORIGIN, true],
            [`${ORIGIN}/`, true],
            [`${ORIGIN}/apps/x/ui`, true],
            ["https://herp.his.evil", false],
            ["http://herp.his", false],
        ] as Array<[string, boolean]>) {
            const bridge = makeBridge("android");
            bridge.start();
            assert.equal(of(bridge.handleMessage({ url, data: ready() }), "sessionStarted").length, accepted ? 1 : 0, url);
        }
    });

    it("refuses subframe messages when the platform says so", () => {
        const bridge = makeBridge("ios");
        bridge.start();
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: ready(), isMainFrame: false }), []);
    });

    it("refuses messages the contract refuses", () => {
        const bridge = makeBridge();
        bridge.start();
        for (const data of ["", "nope", msg({ type: "ready" }), JSON.stringify({ v: 2, type: "ready", screens: [], features: [] }), msg({ type: "hello" })]) {
            assert.deepEqual(bridge.handleMessage({ url: PAGE, data }), [], data);
        }
    });

    it("refuses ready before the shell tracks the page", () => {
        const bridge = makeBridge();
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: ready() }), []);
    });

    it("needs the current nonce on everything but ready and session-less error", () => {
        const { bridge, nonce } = initialized();
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "close", session: "f".repeat(32) }) }), []);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "close" }) }), []);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "close", session: nonce }) }), [{ type: "close" }]);
    });

    it("passes submitted, navigate and openExternal through", () => {
        const { bridge, nonce } = initialized();
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "submitted", session: nonce, taskHid: TASK, button: "submit" }) }),
            [{ type: "submitted", taskHid: TASK, button: "submit" }]);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "navigate", session: nonce, screen: { kind: "display", contentHid: CONTENT } }) }),
            [{ type: "navigate", screen: { kind: "display", contentHid: CONTENT } }]);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "openExternal", session: nonce, url: "tel:+491234" }) }),
            [{ type: "openExternal", url: "tel:+491234" }]);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "openExternal", session: nonce, url: "javascript:alert(1)" }) }), []);
    });

    it("passes jobFired through only with the current nonce and a usable job id", () => {
        const { bridge, nonce } = initialized();
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "jobFired", session: nonce, jobId: "job-1" }) }),
            [{ type: "jobFired", jobId: "job-1" }]);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "jobFired", session: "f".repeat(32), jobId: "job-1" }) }), []);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "jobFired", jobId: "job-1" }) }), []);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "jobFired", session: nonce, jobId: "" }) }), []);
        assert.deepEqual(bridge.handleMessage({ url: "https://evil.example/mobile.html", data: msg({ type: "jobFired", session: nonce, jobId: "job-1" }) }), []);
    });
});

// ── Page sessions ──────────────────────────────────────────────────────

describe("page sessions", () => {
    it("holds init until the screen is known and sends it with a 128-bit nonce", () => {
        const bridge = makeBridge("ios", "Tenant.cccccccccccccccccccccccc");
        const start = bridge.start();
        assert.deepEqual(of(start, "armTimer"), [{ type: "armTimer", timer: "ready", id: 1, ms: READY_TIMEOUT_MS }]);
        const onReady = bridge.handleMessage({ url: PAGE, data: ready() });
        assert.deepEqual(of(onReady, "clearTimer"), [{ type: "clearTimer", timer: "ready" }]);
        assert.equal(of(onReady, "needToken").length, 0);

        const request = needToken(bridge.setScreen({ kind: "task", taskHid: TASK }));
        assert.equal(request.purpose, "init");
        const effects = bridge.deliverToken(request, { ok: true, token: "tok-1", expiresIn: 179.6 });
        const [init] = injected(effects);
        assert.deepEqual({ ...init, session: "<nonce>" }, {
            v: 1, type: "init", session: "<nonce>", token: "tok-1", expiresIn: 179,
            tenant: "Tenant.cccccccccccccccccccccccc", screen: { kind: "task", taskHid: TASK }, features: [],
        });
        assert.match(init!.session, /^[0-9a-f]{32}$/);
        assert.deepEqual(of(effects, "armTimer").map((e) => [e.timer, e.ms]), [["loaded", LOADED_TIMEOUT_MS]]);
    });

    it("sends init right away when the screen was set before ready", () => {
        const bridge = makeBridge();
        bridge.start();
        assert.deepEqual(bridge.setScreen({ kind: "display", contentHid: CONTENT }), []);
        assert.equal(needToken(bridge.handleMessage({ url: PAGE, data: ready() })).purpose, "init");
    });

    it("asks for the init token only once", () => {
        const bridge = makeBridge();
        bridge.start();
        bridge.handleMessage({ url: PAGE, data: ready() });
        needToken(bridge.setScreen({ kind: "task", taskHid: TASK }));
        assert.deepEqual(bridge.setScreen({ kind: "task", taskHid: TASK }), []);
    });

    it("starts a new session (nonce, generation) on every ready", () => {
        const { bridge, nonce } = initialized();
        const before = bridge.snapshot().generation;
        const effects = bridge.handleMessage({ url: PAGE, data: ready() });
        assert.equal(of(effects, "sessionStarted").length, 1);
        assert.equal(bridge.snapshot().generation, before + 1);
        // The old nonce is dead.
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "close", session: nonce }) }), []);
        // The screen is still known, so the new page gets its own init with a new nonce.
        const [init] = injected(bridge.deliverToken(needToken(effects), { ok: true, token: "tok-2", expiresIn: 100 }));
        assert.ok(init && init.session !== nonce);
    });

    it("keeps the nonce over a fragment onLoadStart and a replaceState onLoad", () => {
        const { bridge, nonce } = initialized();
        assert.deepEqual(bridge.trackTopUrl(`${PAGE}#details`), []);
        assert.deepEqual(bridge.trackTopUrl(PAGE), []);
        assert.deepEqual(bridge.handleMessage({ url: `${PAGE}#details`, data: msg({ type: "close", session: nonce }) }), [{ type: "close" }]);
    });

    it("drops a reply whose page session is gone", () => {
        const bridge = makeBridge();
        bridge.start();
        bridge.handleMessage({ url: PAGE, data: ready() });
        const request = needToken(bridge.setScreen({ kind: "task", taskHid: TASK }));
        // The page reloaded while the shell waited for a refresh.
        const second = bridge.handleMessage({ url: PAGE, data: ready() });
        assert.deepEqual(bridge.deliverToken(request, { ok: true, token: "late", expiresIn: 100 }), []);
        assert.equal(injected(bridge.deliverToken(needToken(second), { ok: true, token: "fresh", expiresIn: 100 }))[0]?.type, "init");

        // A shell reload drops it as well.
        const { bridge: other, nonce } = initialized();
        const tokenRequest = needToken(other.handleMessage({ url: PAGE, data: msg({ type: "requestToken", session: nonce, requestId: "r1" }) }));
        other.reload();
        assert.deepEqual(other.deliverToken(tokenRequest, { ok: true, token: "late", expiresIn: 100 }), []);
    });

    it("answers requestToken with token or tokenUnavailable", () => {
        const { bridge, nonce } = initialized();
        const request = needToken(bridge.handleMessage({ url: PAGE, data: msg({ type: "requestToken", session: nonce, requestId: "r1" }) }));
        assert.deepEqual(injected(bridge.deliverToken(request, { ok: true, token: "tok-9", expiresIn: 45.9 })),
            [{ v: 1, type: "token", session: nonce, requestId: "r1", token: "tok-9", expiresIn: 45 }]);
        assert.deepEqual(injected(bridge.deliverToken(request, { ok: false, reason: "sessionEnded" })),
            [{ v: 1, type: "tokenUnavailable", session: nonce, requestId: "r1", reason: "sessionEnded" }]);
    });

    it("sends no init without a token and retries on request", () => {
        const bridge = makeBridge();
        bridge.start();
        bridge.handleMessage({ url: PAGE, data: ready() });
        const request = needToken(bridge.setScreen({ kind: "task", taskHid: TASK }));
        const offline = bridge.deliverToken(request, { ok: false, reason: "offline" });
        assert.equal(of(offline, "inject").length, 0);
        assert.deepEqual(of(offline, "error"), [{ type: "error", error: "offline" }]);
        assert.equal(bridge.snapshot().initSent, false);

        const retry = needToken(bridge.retryInit());
        assert.equal(injected(bridge.deliverToken(retry, { ok: true, token: "tok", expiresIn: 60 }))[0]?.type, "init");
        assert.equal(bridge.snapshot().failed, undefined);

        const ended = makeBridge();
        ended.start();
        ended.handleMessage({ url: PAGE, data: ready() });
        const endedRequest = needToken(ended.setScreen({ kind: "task", taskHid: TASK }));
        assert.deepEqual(of(ended.deliverToken(endedRequest, { ok: false, reason: "sessionEnded" }), "error"), [{ type: "error", error: "sessionEnded" }]);
    });

    it("an unsupported screen kind is a server too old", () => {
        const bridge = makeBridge();
        bridge.start();
        bridge.handleMessage({ url: PAGE, data: ready(["display"]) });
        assert.deepEqual(of(bridge.setScreen({ kind: "task", taskHid: TASK }), "error"), [{ type: "error", error: "serverTooOld" }]);
    });
});

// ── Errors, back and timers ────────────────────────────────────────────

describe("page errors", () => {
    it("accepts a session-less error only from the tracked page", () => {
        const before = makeBridge("android");
        assert.deepEqual(before.handleMessage({ url: ORIGIN, data: msg({ type: "error", code: "bootFailed" }) }), []);

        const ios = makeBridge("ios");
        ios.start();
        assert.deepEqual(ios.handleMessage({ url: `${ORIGIN}/apps/x/ui`, data: msg({ type: "error", code: "bootFailed" }) }), []);
        assert.deepEqual(of(ios.handleMessage({ url: PAGE, data: msg({ type: "error", code: "bootFailed", message: "chunk" }) }), "error"),
            [{ type: "error", error: "bootFailed", message: "chunk" }]);

        const { bridge } = initialized();
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: msg({ type: "error", code: "bootFailed", session: "0".repeat(32) }) }), []);
    });

    it("bootFailed is a native error; Retry reloads and a new ready works", () => {
        const bridge = makeBridge();
        bridge.start();
        bridge.handleMessage({ url: PAGE, data: ready() });
        const effects = bridge.handleMessage({ url: PAGE, data: msg({ type: "error", code: "bootFailed" }) });
        assert.deepEqual(of(effects, "error"), [{ type: "error", error: "bootFailed" }]);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: ready() }), []);
        const reload = bridge.reload();
        assert.equal(of(reload, "reload").length, 1);
        assert.equal(of(reload, "armTimer")[0]?.timer, "ready");
        assert.equal(of(bridge.handleMessage({ url: PAGE, data: ready() }), "sessionStarted").length, 1);
    });

    it("reloadRequired reloads once, then fails", () => {
        const bridge = makeBridge();
        bridge.start();
        const first = bridge.handleMessage({ url: PAGE, data: msg({ type: "error", code: "reloadRequired" }) });
        assert.equal(of(first, "reload").length, 1);
        const second = bridge.handleMessage({ url: PAGE, data: msg({ type: "error", code: "reloadRequired" }) });
        assert.equal(of(second, "reload").length, 0);
        assert.deepEqual(of(second, "error"), [{ type: "error", error: "bootFailed" }]);
    });
});

describe("back", () => {
    it("is native before loaded and goes to the page after", () => {
        const { bridge, nonce } = initialized();
        assert.deepEqual(bridge.back(), [{ type: "popNative" }]);
        const loaded = bridge.handleMessage({ url: PAGE, data: msg({ type: "loaded", session: nonce, title: "Approve order" }) });
        assert.deepEqual(of(loaded, "loaded"), [{ type: "loaded", title: "Approve order" }]);
        assert.deepEqual(of(loaded, "clearTimer"), [{ type: "clearTimer", timer: "loaded" }]);
        assert.deepEqual(injected(bridge.back()), [{ v: 1, type: "back", session: nonce }]);
        assert.equal(bridge.snapshot().title, "Approve order");
    });

    it("is native again after the page reloaded itself", () => {
        const { bridge, nonce } = initialized();
        bridge.handleMessage({ url: PAGE, data: msg({ type: "loaded", session: nonce }) });
        bridge.handleMessage({ url: PAGE, data: ready() });
        assert.deepEqual(bridge.back(), [{ type: "popNative" }]);
    });

    it("resume goes only to a page that got init", () => {
        const bridge = makeBridge();
        bridge.start();
        bridge.handleMessage({ url: PAGE, data: ready() });
        assert.deepEqual(bridge.resume(), []);
        const { bridge: live, nonce } = initialized();
        assert.deepEqual(injected(live.resume()), [{ v: 1, type: "resume", session: nonce }]);
    });
});

describe("timers", () => {
    it("no valid ready within 10 s: server too old", () => {
        const bridge = makeBridge();
        const [arm] = of(bridge.start(), "armTimer");
        assert.deepEqual(of(bridge.timerFired("ready", arm!.id), "error"), [{ type: "error", error: "serverTooOld" }]);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: ready() }), []);
    });

    it("a cleared or superseded ready timer does nothing", () => {
        const bridge = makeBridge();
        const [first] = of(bridge.start(), "armTimer");
        const [second] = of(bridge.reload(), "armTimer");
        assert.deepEqual(bridge.timerFired("ready", first!.id), []);
        bridge.handleMessage({ url: PAGE, data: ready() });
        assert.deepEqual(bridge.timerFired("ready", second!.id), []);
    });

    it("the loaded watchdog reports Still loading; a late loaded still lifts the overlay", () => {
        const { bridge, nonce, effects } = initialized();
        const [arm] = of(effects, "armTimer");
        assert.equal(arm?.timer, "loaded");
        assert.deepEqual(bridge.timerFired("loaded", arm!.id), [{ type: "error", error: "stillLoading" }]);
        assert.deepEqual(of(bridge.handleMessage({ url: PAGE, data: msg({ type: "loaded", session: nonce }) }), "loaded"), [{ type: "loaded" }]);
        assert.equal(bridge.snapshot().failed, undefined);
    });

    it("loaded in time disarms the watchdog", () => {
        const { bridge, nonce, effects } = initialized();
        const [arm] = of(effects, "armTimer");
        bridge.handleMessage({ url: PAGE, data: msg({ type: "loaded", session: nonce }) });
        assert.deepEqual(bridge.timerFired("loaded", arm!.id), []);
    });
});

describe("top URL check", () => {
    it("an unexpected top URL stops loading and closes the screen", () => {
        const { bridge, nonce } = initialized("android");
        const effects = bridge.trackTopUrl(`${ORIGIN}/`);
        assert.deepEqual(effects.filter((e) => e.type === "stopLoading" || e.type === "error"),
            [{ type: "stopLoading" }, { type: "error", error: "unexpectedNavigation" }]);
        assert.deepEqual(bridge.handleMessage({ url: ORIGIN, data: msg({ type: "requestToken", session: nonce, requestId: "r" }) }), []);
        assert.deepEqual(bridge.handleMessage({ url: ORIGIN, data: ready() }), []);
        assert.deepEqual(bridge.resume(), []);
    });

    it("a query on the page URL is not the page", () => {
        const bridge = makeBridge();
        bridge.start();
        assert.equal(of(bridge.trackTopUrl(`${PAGE}?x=1`), "error").length, 1);
    });
});

// ── Task button bar ────────────────────────────────────────────────────

const SAVE = { key: "submit", label: "Save", primary: true };
const DECLINE = { key: "decline", label: "Decline", color: "error", icon: "close" };

function taskButtons(nonce: string, buttons: unknown[], busy = false): string {
    return msg({ type: "taskButtons", session: nonce, buttons, busy });
}

describe("task buttons", () => {
    it("hands the page's buttons to the host, only from the current session", () => {
        const { bridge, nonce } = initialized();
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: taskButtons("f".repeat(32), [SAVE]) }), []);
        assert.deepEqual(bridge.handleMessage({ url: `${ORIGIN}/apps/x/ui`, data: taskButtons(nonce, [SAVE]) }), []);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE]) }),
            [{ type: "taskButtons", buttons: [DECLINE, SAVE], busy: false }]);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, []) }), [{ type: "taskButtons", buttons: [], busy: false }]);
    });

    it("refuses a malformed list as a whole", () => {
        const { bridge, nonce } = initialized();
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [SAVE, { key: "x", label: "" }]) }), []);
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [SAVE, SAVE]) }), []);
    });

    it("presses only a listed key, not while busy, and marks the pressed button", () => {
        const { bridge, nonce } = initialized();
        assert.deepEqual(bridge.pressButton("submit"), []);
        bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE]) });
        assert.deepEqual(bridge.pressButton("other"), []);

        assert.deepEqual(injected(bridge.pressButton("decline")), [{ v: 1, type: "pressButton", session: nonce, key: "decline" }]);
        assert.deepEqual(of(bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE], true) }), "taskButtons"),
            [{ type: "taskButtons", buttons: [DECLINE, SAVE], busy: true, pressed: "decline" }]);
        assert.deepEqual(bridge.pressButton("submit"), []);

        // Validation failed: the page is idle again, the spinner goes.
        assert.deepEqual(bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE]) }),
            [{ type: "taskButtons", buttons: [DECLINE, SAVE], busy: false }]);
        assert.equal(injected(bridge.pressButton("submit")).length, 1);
    });

    it("keeps the pressed key through an idle update until the page turns busy", () => {
        const { bridge, nonce } = initialized();
        bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE]) });
        bridge.pressButton("submit");
        const [idle] = of(bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE]) }), "taskButtons");
        assert.deepEqual(idle, { type: "taskButtons", buttons: [DECLINE, SAVE], busy: false, pressed: "submit" });
        const [gone] = bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE], true) });
        assert.deepEqual(gone, { type: "taskButtons", buttons: [DECLINE], busy: true });
    });

    it("refuses a second tap until the page answered the first", () => {
        const { bridge, nonce } = initialized();
        bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE]) });
        const first = bridge.pressButton("decline");
        assert.deepEqual(of(first, "armTimer").map((effect) => [effect.timer, effect.ms]), [["press", PRESS_ANSWER_TIMEOUT_MS]]);
        // Tapped again before the page's busy echo: refused, the spinner stays on the first button.
        assert.deepEqual(bridge.pressButton("submit"), []);
        const answer = bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE], true) });
        assert.deepEqual(of(answer, "clearTimer"), [{ type: "clearTimer", timer: "press" }]);
        assert.deepEqual(of(answer, "taskButtons"), [{ type: "taskButtons", buttons: [DECLINE, SAVE], busy: true, pressed: "decline" }]);
    });

    it("releases a press the page never answered after the timeout", () => {
        const { bridge, nonce } = initialized();
        bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [DECLINE, SAVE]) });
        const [arm] = of(bridge.pressButton("decline"), "armTimer");
        assert.ok(arm);
        assert.deepEqual(bridge.pressButton("submit"), []);
        assert.deepEqual(bridge.timerFired("press", arm.id), [{ type: "taskButtons", buttons: [DECLINE, SAVE], busy: false }]);
        assert.deepEqual(bridge.timerFired("press", arm.id), []);
        assert.equal(injected(bridge.pressButton("submit")).length, 1);
    });

    it("clears the bar when the page starts a new session or the shell reloads", () => {
        const { bridge, nonce } = initialized();
        bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [SAVE]) });
        assert.deepEqual(of(bridge.handleMessage({ url: PAGE, data: ready() }), "taskButtons"), [{ type: "taskButtons", buttons: [], busy: false }]);
        assert.deepEqual(bridge.pressButton("submit"), []);

        const second = initialized();
        second.bridge.handleMessage({ url: PAGE, data: taskButtons(second.nonce, [SAVE]) });
        assert.deepEqual(of(second.bridge.reload(), "taskButtons"), [{ type: "taskButtons", buttons: [], busy: false }]);
        assert.deepEqual(of(second.bridge.reload(), "taskButtons"), []);
    });

    it("clears the bar on a terminal error, not on a recoverable one", () => {
        const { bridge, nonce } = initialized();
        bridge.handleMessage({ url: PAGE, data: taskButtons(nonce, [SAVE]) });
        assert.deepEqual(of(bridge.timerFired("loaded", 999), "taskButtons"), []);
        const effects = bridge.trackTopUrl(`${ORIGIN}/elsewhere`);
        assert.deepEqual(of(effects, "taskButtons"), [{ type: "taskButtons", buttons: [], busy: false }]);
        assert.deepEqual(bridge.pressButton("submit"), []);
    });
});

describe("viewport inset", () => {
    it("normalises to whole pixels within the contract", () => {
        assert.equal(normalizeBottomInset(0), 0);
        assert.equal(normalizeBottomInset(-3), 0);
        assert.equal(normalizeBottomInset(Number.NaN), 0);
        assert.equal(normalizeBottomInset(Number.POSITIVE_INFINITY), 0);
        assert.equal(normalizeBottomInset(88.2), 89);
        assert.equal(normalizeBottomInset(10_000), 4096);
    });

    it("waits for init, then sends only changes", () => {
        const bridge = makeBridge();
        bridge.start();
        assert.deepEqual(bridge.setBottomInset(90), []);
        bridge.handleMessage({ url: PAGE, data: ready() });
        const request = needToken(bridge.setScreen({ kind: "task", taskHid: TASK }));
        const messages = injected(bridge.deliverToken(request, { ok: true, token: "t", expiresIn: 60 }));
        const nonce = messages[0]!.session;
        assert.deepEqual(messages.map((message) => message.type), ["init", "viewport"]);
        assert.deepEqual(messages[1], { v: 1, type: "viewport", session: nonce, bottomInset: 90 });

        assert.deepEqual(bridge.setBottomInset(90), []);
        assert.deepEqual(injected(bridge.setBottomInset(0)), [{ v: 1, type: "viewport", session: nonce, bottomInset: 0 }]);
    });

    it("sends nothing for a zero inset at init, and re-sends to a reloaded page", () => {
        const { bridge, effects } = initialized();
        assert.deepEqual(injected(effects).map((message) => message.type), ["init"]);
        assert.equal(injected(bridge.setBottomInset(70)).length, 1);

        const request = needToken(bridge.handleMessage({ url: PAGE, data: ready() }));
        const messages = injected(bridge.deliverToken(request, { ok: true, token: "t", expiresIn: 60 }));
        assert.deepEqual(messages.map((message) => message.type), ["init", "viewport"]);
        assert.deepEqual(messages[1], { v: 1, type: "viewport", session: messages[0]!.session, bottomInset: 70 });
    });
});

// ── Injection ──────────────────────────────────────────────────────────

describe("buildReplyScript", () => {
    const nasty = "a\"b'c\\d e f</script><script>alert(1)</script>${x}`";

    it("delivers page-supplied strings intact and only inside the encoded literal", () => {
        const message: MobileShellMessage = { v: 1, type: "tokenUnavailable", session: "s".repeat(32), requestId: nasty, reason: "offline" };
        const script = buildReplyScript(ORIGIN, message)!;
        assert.ok(!script.includes(" ") && !script.includes(" "));
        assert.ok(!script.toLowerCase().includes("</script"));
        const [raw] = evaluate(script);
        assert.equal(typeof raw, "string");
        assert.deepEqual(JSON.parse(raw as string), message);
    });

    it("is a no-op on any other document", () => {
        const script = buildReplyScript(ORIGIN, { v: 1, type: "back", session: "s".repeat(32) })!;
        assert.deepEqual(evaluate(script, { origin: "https://evil.example", pathname: "/mobile.html" }), []);
        assert.deepEqual(evaluate(script, { origin: ORIGIN, pathname: "/" }), []);
        assert.deepEqual(evaluate(script, { origin: ORIGIN, pathname: "/mobile.html" }).length, 1);
    });

    it("does nothing without the page's bridge", () => {
        const script = buildReplyScript(ORIGIN, { v: 1, type: "back", session: "s".repeat(32) })!;
        const sandbox: Record<string, unknown> = { location: { origin: ORIGIN, pathname: "/mobile.html" } };
        sandbox.window = sandbox;
        assert.equal(vm.runInNewContext(script, sandbox), true);
    });

    it("refuses messages the contract refuses", () => {
        const invalid = { v: 1, type: "back", session: "" } as MobileShellMessage;
        assert.equal(buildReplyScript(ORIGIN, invalid), undefined);
    });
});

// ── Navigation gate ────────────────────────────────────────────────────

describe("decideNavigation", () => {
    const ios = { origin: ORIGIN, pageUrl: PAGE, platform: "ios" as const };
    const android = { origin: ORIGIN, pageUrl: PAGE, platform: "android" as const };

    it("iOS top frame: the page (any hash) only", () => {
        assert.deepEqual(decideNavigation(ios, { url: PAGE, isTopFrame: true, navigationType: "other" }), { allow: true });
        assert.deepEqual(decideNavigation(ios, { url: `${PAGE}#a`, isTopFrame: true, navigationType: "click" }), { allow: true });
        assert.deepEqual(decideNavigation(ios, { url: `${ORIGIN}/`, isTopFrame: true, navigationType: "other" }), { allow: false });
        assert.deepEqual(decideNavigation(ios, { url: `${PAGE}?a=1`, isTopFrame: true, navigationType: "other" }), { allow: false });
    });

    it("iOS top frame: only clicks on http(s), tel and mailto go outside", () => {
        assert.deepEqual(decideNavigation(ios, { url: "https://example.com/x", isTopFrame: true, navigationType: "click" }),
            { allow: false, openExternal: "https://example.com/x" });
        assert.deepEqual(decideNavigation(ios, { url: "https://example.com/x", isTopFrame: true, navigationType: "other" }), { allow: false });
        assert.deepEqual(decideNavigation(ios, { url: "mailto:a@b.c", isTopFrame: true, navigationType: "click" }), { allow: false, openExternal: "mailto:a@b.c" });
        assert.deepEqual(decideNavigation(ios, { url: "javascript:alert(1)", isTopFrame: true, navigationType: "click" }), { allow: false });
        assert.deepEqual(decideNavigation(ios, { url: "file:///etc/passwd", isTopFrame: true, navigationType: "click" }), { allow: false });
    });

    it("look-alike hosts are other origins", () => {
        for (const url of ["https://herp.his.evil/mobile.html", "https://herp.his@evil/mobile.html", "http://herp.his/mobile.html", "https://herp.his:444/mobile.html"]) {
            assert.equal(decideNavigation(ios, { url, isTopFrame: true, navigationType: "other" }).allow, false, url);
            assert.equal(decideNavigation(android, { url, isTopFrame: true }).allow, false, url);
        }
        assert.equal(decideNavigation(ios, { url: "https://herp.his@evil/mobile.html", isTopFrame: true, navigationType: "click" }).openExternal,
            "https://herp.his@evil/mobile.html");
    });

    it("iOS subframes: same origin, about:blank/srcdoc and same-origin blob:, nothing outside", () => {
        assert.deepEqual(decideNavigation(ios, { url: `${ORIGIN}/apps/pdf/ui`, isTopFrame: false, navigationType: "other" }), { allow: true });
        assert.deepEqual(decideNavigation(ios, { url: "about:blank", isTopFrame: false }), { allow: true });
        assert.deepEqual(decideNavigation(ios, { url: "about:srcdoc", isTopFrame: false }), { allow: true });
        assert.deepEqual(decideNavigation(ios, { url: `blob:${ORIGIN}/0b6a`, isTopFrame: false }), { allow: true });
        assert.deepEqual(decideNavigation(ios, { url: "blob:https://evil.example/0b6a", isTopFrame: false }), { allow: false });
        assert.deepEqual(decideNavigation(ios, { url: "https://evil.example/", isTopFrame: false, navigationType: "click" }), { allow: false });
        assert.deepEqual(decideNavigation(ios, { url: "javascript:1", isTopFrame: false }), { allow: false });
    });

    it("Android: same origin allowed, everything else cancelled silently", () => {
        assert.deepEqual(decideNavigation(android, { url: PAGE, isTopFrame: true }), { allow: true });
        assert.deepEqual(decideNavigation(android, { url: `${ORIGIN}/apps/pdf/ui`, isTopFrame: true }), { allow: true });
        assert.deepEqual(decideNavigation(android, { url: "https://example.com/", isTopFrame: true, navigationType: "click" }), { allow: false });
        assert.deepEqual(decideNavigation(android, { url: "tel:123", isTopFrame: true }), { allow: false });
        assert.deepEqual(decideNavigation(android, { url: "about:blank", isTopFrame: true }), { allow: false });
        assert.deepEqual(decideNavigation(android, { url: "garbage" }), { allow: false });
    });

    it("onOpenWindow hands http(s), tel and mailto to Linking", () => {
        assert.deepEqual(decideOpenWindow("https://example.com/a"), { openExternal: "https://example.com/a" });
        assert.deepEqual(decideOpenWindow("tel:+49"), { openExternal: "tel:+49" });
        assert.deepEqual(decideOpenWindow("javascript:alert(1)"), {});
        assert.deepEqual(decideOpenWindow("intent://x#Intent;end"), {});
    });
});
