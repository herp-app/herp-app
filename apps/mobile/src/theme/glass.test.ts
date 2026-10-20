import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { drawsGlass, glassPending, type IGlassSupport } from "./glass";

/**
 * @file Tests of when the shell draws Liquid Glass: iOS with both availability checks, never with
 * reduced transparency or on other platforms, and never before Reduce Transparency is known.
 */

describe("drawsGlass", () => {
    const ios26: IGlassSupport = { platform: "ios", liquidGlassAvailable: true, glassEffectAPIAvailable: true, reduceTransparency: false };

    it("draws glass on iOS 26 with the runtime API", () => {
        assert.equal(drawsGlass(ios26), true);
    });
    it("keeps the solid surfaces on older iOS and on betas without the API", () => {
        assert.equal(drawsGlass({ ...ios26, liquidGlassAvailable: false }), false);
        assert.equal(drawsGlass({ ...ios26, glassEffectAPIAvailable: false }), false);
    });
    it("keeps the solid surfaces when transparency is reduced", () => {
        assert.equal(drawsGlass({ ...ios26, reduceTransparency: true }), false);
    });
    it("never draws glass on Android", () => {
        assert.equal(drawsGlass({ ...ios26, platform: "android" }), false);
    });
    it("draws no glass while Reduce Transparency is not known yet", () => {
        assert.equal(drawsGlass({ ...ios26, reduceTransparency: undefined }), false);
    });
});

describe("glassPending", () => {
    const ios26: IGlassSupport = { platform: "ios", liquidGlassAvailable: true, glassEffectAPIAvailable: true, reduceTransparency: undefined };

    it("waits for the Reduce Transparency answer on a glass-capable device", () => {
        assert.equal(glassPending(ios26), true);
    });
    it("is settled once the answer is in, either way", () => {
        assert.equal(glassPending({ ...ios26, reduceTransparency: false }), false);
        assert.equal(glassPending({ ...ios26, reduceTransparency: true }), false);
    });
    it("never waits where glass is impossible anyway", () => {
        assert.equal(glassPending({ ...ios26, platform: "android" }), false);
        assert.equal(glassPending({ ...ios26, liquidGlassAvailable: false }), false);
        assert.equal(glassPending({ ...ios26, glassEffectAPIAvailable: false }), false);
    });
});
