import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { APP_CALLER_HEADER, TENANT_HEADER, callerOf, tenantOf } from "./appCaller.js";

/**
 * @file Specs of the app header readers: the forwarded caller and the tenant a request names.
 */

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

describe("tenantOf", () => {
    it("reads the tenant a request names", () => {
        assert.equal(tenantOf({ [TENANT_HEADER]: " Content__system__tenants.bbbbbbbbbbbbbbbbbbbbbbbb " }), "Content__system__tenants.bbbbbbbbbbbbbbbbbbbbbbbb");
        assert.equal(tenantOf({ [TENANT_HEADER]: ["t1", "t2"] }), "t1");
    });

    it("is nothing without one", () => {
        assert.equal(tenantOf({}), undefined);
        assert.equal(tenantOf({ [TENANT_HEADER]: " " }), undefined);
    });
});
