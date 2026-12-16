import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { defaultLabelOf } from "./defaultLabel.js";

/**
 * @file Tests of the label a record gets when nothing else names it.
 */

describe("defaultLabelOf", () => {
    it("prefers title, then label, name, email and number", () => {
        assert.equal(defaultLabelOf({ name: "n", label: "l", title: "t" }), "t");
        assert.equal(defaultLabelOf({ name: "n", label: "l" }), "l");
        assert.equal(defaultLabelOf({ email: "a@b.de", name: "n" }), "n");
        assert.equal(defaultLabelOf({ number: "A-1", email: "a@b.de" }), "a@b.de");
        assert.equal(defaultLabelOf({ number: 42 }), "42");
    });

    it("falls through empty or hid-shaped preferred fields", () => {
        assert.equal(defaultLabelOf({ title: "", name: "HIS" }), "HIS");
        assert.equal(defaultLabelOf({ title: "   ", name: "HIS" }), "HIS");
        assert.equal(defaultLabelOf({ title: null, name: "HIS" }), "HIS");
        assert.equal(defaultLabelOf({ name: "Content__system__tenants.0123456789abcdef01234567", label: "Main" }), "Main");
    });

    it("takes the first displayable string field as last resort", () => {
        assert.equal(defaultLabelOf({
            _hid: "Content__system__tenants.0123456789abcdef01234567",
            createdBy: "someone",
            type: "content",
            logo: "Content__system__assets.0123456789abcdef01234567",
            timezone: "",
            company: "Hoffmann Print",
            city: "Ulm",
        }), "Hoffmann Print");
    });

    it("collapses whitespace", () => {
        assert.equal(defaultLabelOf({ title: "  Main \n tenant " }), "Main tenant");
    });

    it("yields nothing without a usable value", () => {
        assert.equal(defaultLabelOf(undefined), undefined);
        assert.equal(defaultLabelOf({}), undefined);
        assert.equal(defaultLabelOf({ _hid: "x", createdAt: "2026-10-16", count: 3 }), undefined);
    });
});
