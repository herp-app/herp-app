import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { APP_CALLER_HEADER, APP_USER_TOKEN_HEADER, TENANT_HEADER, callerOf, tenantOf, userTokenOf } from "./appCaller.js";

/**
 * @file Specs of the app header readers: the forwarded caller, the tenant a request names and the
 * delegated user token.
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

describe("userTokenOf", () => {
    it("is read from x-herp-user-token", () => {
        assert.equal(APP_USER_TOKEN_HEADER, "x-herp-user-token");
    });

    it("reads the forwarded token, the first of a repeated header", () => {
        assert.equal(userTokenOf({ [APP_USER_TOKEN_HEADER]: "eyJ.a.b" }), "eyJ.a.b");
        assert.equal(userTokenOf({ [APP_USER_TOKEN_HEADER]: ["eyJ.first", "eyJ.second"] }), "eyJ.first");
    });

    it("trims the value", () => {
        assert.equal(userTokenOf({ [APP_USER_TOKEN_HEADER]: "  eyJ.a.b \t" }), "eyJ.a.b");
    });

    it("is nothing without one or with a blank one", () => {
        assert.equal(userTokenOf({}), undefined);
        assert.equal(userTokenOf({ [APP_USER_TOKEN_HEADER]: "" }), undefined);
        assert.equal(userTokenOf({ [APP_USER_TOKEN_HEADER]: "  " }), undefined);
        assert.equal(userTokenOf({ [APP_USER_TOKEN_HEADER]: [] }), undefined);
        assert.equal(userTokenOf({ [APP_USER_TOKEN_HEADER]: undefined }), undefined);
    });
});
