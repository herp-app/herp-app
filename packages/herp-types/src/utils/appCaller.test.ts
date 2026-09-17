import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { APP_CALLER_HEADER, callerOf } from "./appCaller.js";

describe("callerOf", () => {
    it("reads the forwarded user hid", () => {
        assert.equal(callerOf({ [APP_CALLER_HEADER]: "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa" }), "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa");
        assert.equal(callerOf({ [APP_CALLER_HEADER]: ["Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa"] }), "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa");
    });

    it("is nothing without a user", () => {
        assert.equal(callerOf({}), undefined);
        assert.equal(callerOf({ [APP_CALLER_HEADER]: "" }), undefined);
    });
});
