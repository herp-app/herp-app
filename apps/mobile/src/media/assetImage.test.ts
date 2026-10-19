import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    IMAGE_FAILED,
    assetHidOf,
    assetPreviewPath,
    imageAttemptsKey,
    imageLoadReducer,
    imageTenantAttempts,
    initialImageLoad,
    probeResultOf,
    type ImageLoadEvent,
    type ImageLoadState,
} from "./assetImage";

/**
 * @file Tests of assetImage: asset hid extraction, preview path, tenant attempt order and key,
 * the image load reducer (token, probe, next scope, stall and retry) and probe status mapping.
 */

const ASSET = "Content__system__assets.0123456789abcdef01234567";

describe("assetHidOf", () => {
    it("reads the stored hid string", () => {
        assert.equal(assetHidOf(ASSET), ASSET);
        assert.equal(assetHidOf(` ${ASSET} `), ASSET);
    });

    it("reads populated records, nested hids and lists", () => {
        assert.equal(assetHidOf({ _hid: ASSET, filename: "logo.png" }), ASSET);
        assert.equal(assetHidOf({ _hid: { _hid: ASSET } }), ASSET);
        assert.equal(assetHidOf([undefined, { _hid: ASSET }]), ASSET);
    });

    it("refuses anything that is no hid", () => {
        for (const value of [undefined, null, "", "logo.png", "Content__system__assets.abc", "../x.0123456789abcdef01234567",
            `${ASSET}/blob`, "data:image/png;base64,AAAA", 42, {}, { _hid: 3 }, []]) {
            assert.equal(assetHidOf(value), undefined, String(value));
        }
    });

    it("stops on deep nesting", () => {
        let value: unknown = ASSET;
        for (let i = 0; i < 10; i += 1) value = { _hid: value };
        assert.equal(assetHidOf(value), undefined);
    });

    it("builds the preview path", () => {
        assert.equal(assetPreviewPath(ASSET), `/assets/${ASSET}/preview`);
        assert.equal(assetPreviewPath(ASSET, "k3x9"), `/assets/${ASSET}/preview?v=k3x9`);
        assert.equal(assetPreviewPath(ASSET, ""), `/assets/${ASSET}/preview`);
    });
});

describe("imageTenantAttempts", () => {
    it("tries no tenant header first (like the web's <img>), then the hints without duplicates", () => {
        assert.deepEqual(imageTenantAttempts(), [null]);
        assert.deepEqual(imageTenantAttempts("Tenant.b", undefined, "Tenant.a", "Tenant.b", ""), [null, "Tenant.b", "Tenant.a"]);
        assert.equal(imageAttemptsKey([null, "Tenant.b"]), "-,Tenant.b");
    });
});

function run(state: ImageLoadState, ...events: ImageLoadEvent[]): ImageLoadState {
    return events.reduce(imageLoadReducer, state);
}

describe("imageLoadReducer", () => {
    it("takes a token, then loads", () => {
        const state = run(initialImageLoad(2), { type: "token", token: "t1" }, { type: "loaded" });
        assert.deepEqual(state, { phase: "loaded", attempts: 2, attempt: 0, token: "t1", probed: false });
    });

    it("has nothing to try without attempts or without a token", () => {
        assert.equal(initialImageLoad(0), IMAGE_FAILED);
        assert.equal(run(initialImageLoad(2), { type: "tokenFailed", transient: false }), IMAGE_FAILED);
    });

    it("probes after an error and loads again with a fresh token once", () => {
        const probing = run(initialImageLoad(2), { type: "token", token: "stale" }, { type: "error" });
        assert.deepEqual(probing, { phase: "probing", attempts: 2, attempt: 0 });
        const again = run(probing, { type: "probe", result: "ok" });
        assert.deepEqual(again, { phase: "token", attempts: 2, attempt: 0, probed: true });
        const loaded = run(again, { type: "token", token: "fresh" }, { type: "loaded" });
        assert.deepEqual(loaded, { phase: "loaded", attempts: 2, attempt: 0, token: "fresh", probed: true });
    });

    it("moves to the next tenant scope when this one does not serve the asset", () => {
        const next = run(initialImageLoad(2), { type: "token", token: "t" }, { type: "error" }, { type: "probe", result: "unavailable" });
        assert.deepEqual(next, { phase: "token", attempts: 2, attempt: 1, probed: false });
        // A second error after a good probe is no token problem either.
        const afterProbe = run(initialImageLoad(2), { type: "token", token: "t" }, { type: "error" }, { type: "probe", result: "ok" },
            { type: "token", token: "t2" }, { type: "error" });
        assert.deepEqual(afterProbe, { phase: "token", attempts: 2, attempt: 1, probed: false });
    });

    it("fails after the last scope and on a denied probe", () => {
        const last = run(initialImageLoad(1), { type: "token", token: "t" }, { type: "error" }, { type: "probe", result: "unavailable" });
        assert.equal(last, IMAGE_FAILED);
        const denied = run(initialImageLoad(3), { type: "token", token: "t" }, { type: "error" }, { type: "probe", result: "denied" });
        assert.equal(denied, IMAGE_FAILED);
    });

    it("ignores events that do not fit the phase", () => {
        const token = initialImageLoad(1);
        assert.equal(run(token, { type: "loaded" }, { type: "error" }, { type: "probe", result: "ok" }), token);
        const loaded = run(token, { type: "token", token: "t" }, { type: "loaded" });
        assert.equal(run(loaded, { type: "error" }, { type: "token", token: "x" }), loaded);
        assert.equal(run(IMAGE_FAILED, { type: "token", token: "x" }), IMAGE_FAILED);
    });

    it("classifies probe answers", () => {
        assert.equal(probeResultOf(200), "ok");
        assert.equal(probeResultOf(304), "unavailable");
        assert.equal(probeResultOf(401), "denied");
        assert.equal(probeResultOf(403), "unavailable");
        assert.equal(probeResultOf(404), "unavailable");
        assert.equal(probeResultOf(500), "unavailable");
        assert.equal(probeResultOf(429), "offline");
        assert.equal(probeResultOf(502), "offline");
        assert.equal(probeResultOf(503), "offline");
        assert.equal(probeResultOf(504), "offline");
    });

    it("stalls without an answer and starts the same attempt again on retry", () => {
        const offline = run(initialImageLoad(3), { type: "token", token: "t" }, { type: "error" }, { type: "probe", result: "offline" });
        assert.deepEqual(offline, { phase: "stalled", attempts: 3, attempt: 0 });
        assert.equal(run(offline, { type: "error" }, { type: "loaded" }, { type: "probe", result: "ok" }), offline);
        assert.deepEqual(run(offline, { type: "retry" }), { phase: "token", attempts: 3, attempt: 0, probed: false });
        const noToken = run(initialImageLoad(2), { type: "token", token: "t" }, { type: "error" }, { type: "probe", result: "unavailable" },
            { type: "tokenFailed", transient: true });
        assert.deepEqual(noToken, { phase: "stalled", attempts: 2, attempt: 1 });
        assert.deepEqual(run(noToken, { type: "retry" }, { type: "token", token: "t2" }, { type: "loaded" }),
            { phase: "loaded", attempts: 2, attempt: 1, token: "t2", probed: false });
    });

    it("ignores a retry outside the stalled phase", () => {
        const token = initialImageLoad(1);
        assert.equal(run(token, { type: "retry" }), token);
        assert.equal(run(IMAGE_FAILED, { type: "retry" }), IMAGE_FAILED);
        const loaded = run(token, { type: "token", token: "t" }, { type: "loaded" });
        assert.equal(run(loaded, { type: "retry" }), loaded);
    });
});
