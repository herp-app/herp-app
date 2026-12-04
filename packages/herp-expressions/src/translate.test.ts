import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { translateText } from "./translate.js";

/**
 * @file Specs of the translation templating: a replacement value goes into the text as it is, also
 * when it holds the characters `String.replace` reads as patterns (`$&`, `$'`, `` $` ``, `$$`).
 */

describe("translateText", () => {
    it("puts a replacement value into the text", () => {
        assert.equal(translateText("Continue: $label", { "$label": "Why late?" }), "Continue: Why late?");
    });

    it("keeps the dollar patterns of a replacement value as they are", () => {
        for (const value of ["costs $& more", "a $' b", "a $` b", "only $$5", "$1 and $<name>"]) {
            assert.equal(translateText("Continue: $label", { "$label": value }), `Continue: ${value}`, value);
        }
    });

    it("uses the translation of the text before it puts the value in", () => {
        assert.equal(translateText("Continue: $label", { "$label": "$&" }, { "Continue: $label": "Weiter: $label" }), "Weiter: $&");
    });
});
