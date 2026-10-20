import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { changeAddressMessage, repairMessage } from "./settingsModel";

/**
 * @file Tests of the settings page texts for address changes and re-pairing outcomes.
 */

describe("changeAddressMessage", () => {
    it("is silent on success and names the way out when the session cannot be confirmed", () => {
        assert.equal(changeAddressMessage({ kind: "changed", session: { v: 1, name: "h", apiBase: "https://h/api", deviceName: "d", refreshToken: "r", refreshExpiresAt: "2027-01-01" } }), undefined);
        assert.match(changeAddressMessage({ kind: "notVerified", reason: "otherUser", status: 200 })!, /new code/);
        assert.match(changeAddressMessage({ kind: "currentOffline" })!, /new code/);
        assert.match(changeAddressMessage({ kind: "notVerified", reason: "failed", status: 502 })!, /\(502\)/);
        assert.equal(changeAddressMessage({ kind: "failed", message: "boom" }), "boom");
    });
});

describe("repairMessage", () => {
    it("names the server when it is out of reach", () => {
        assert.equal(repairMessage({ kind: "unreachable" }, "herp HIS"), "Cannot reach herp HIS. Is this phone on the right network?");
        assert.match(repairMessage({ kind: "rejected", reason: "used" }, "x")!, /expired or already used/);
        assert.equal(repairMessage({ kind: "failed", status: 500, message: "boom" }, "x"), "boom");
    });
});
