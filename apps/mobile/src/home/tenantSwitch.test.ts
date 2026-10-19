import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TenantLookup } from "./homeModel";
import {
    TENANT_SWITCH_IDLE,
    planTenantSwitch,
    reconcileAttemptKey,
    reconcileTenant,
    tenantSwitchBlock,
    tenantSwitchHint,
    tenantSwitchReducer,
    type TenantSwitchEvent,
    type TenantSwitchState,
} from "./tenantSwitch";

/**
 * @file Tests of tenantSwitch: the run/page block and its hints, the switch reducer, the tap plan,
 * the automatic replacement of a missing or stale tenant and the reconcile attempt key.
 */

const LIST: TenantLookup = {
    kind: "loaded",
    tenants: [{ hid: "Tenant.a", label: "Main", logo: undefined }, { hid: "Tenant.b", label: "Branch B", logo: undefined }],
};

function run(state: TenantSwitchState, ...events: TenantSwitchEvent[]): TenantSwitchState {
    return events.reduce(tenantSwitchReducer, state);
}

describe("tenantSwitchBlock", () => {
    it("blocks during a run and while a page is open", () => {
        assert.equal(tenantSwitchBlock({ running: false, openPages: 0 }), undefined);
        assert.equal(tenantSwitchBlock({ running: true, openPages: 0 }), "run");
        assert.equal(tenantSwitchBlock({ running: true, openPages: 1 }), "run");
        assert.equal(tenantSwitchBlock({ running: false, openPages: 1 }), "page");
        assert.ok(tenantSwitchHint("run").length > 0);
        assert.notEqual(tenantSwitchHint("run"), tenantSwitchHint("page"));
    });
});

describe("tenantSwitchReducer", () => {
    it("runs idle → switching → idle", () => {
        const switching = run(TENANT_SWITCH_IDLE, { type: "start", target: "Tenant.b" });
        assert.deepEqual(switching, { kind: "switching", target: "Tenant.b" });
        assert.equal(run(switching, { type: "succeeded" }), TENANT_SWITCH_IDLE);
    });

    it("keeps a failure until the sheet closes, and a new start replaces it", () => {
        const failed = run(TENANT_SWITCH_IDLE, { type: "start", target: "Tenant.b" }, { type: "failed", message: "No" });
        assert.deepEqual(failed, { kind: "failed", target: "Tenant.b", message: "No" });
        assert.equal(run(failed, { type: "dismiss" }), TENANT_SWITCH_IDLE);
        assert.deepEqual(run(failed, { type: "start", target: "Tenant.a" }), { kind: "switching", target: "Tenant.a" });
    });

    it("ignores events that do not fit", () => {
        const switching = run(TENANT_SWITCH_IDLE, { type: "start", target: "Tenant.b" });
        assert.equal(run(switching, { type: "start", target: "Tenant.a" }), switching);
        assert.equal(run(switching, { type: "dismiss" }), switching);
        assert.equal(run(TENANT_SWITCH_IDLE, { type: "succeeded" }, { type: "failed", message: "x" }, { type: "dismiss" }), TENANT_SWITCH_IDLE);
    });
});

describe("planTenantSwitch", () => {
    it("switches to another tenant", () => {
        assert.deepEqual(planTenantSwitch({ current: "Tenant.a", target: "Tenant.b", block: undefined, state: TENANT_SWITCH_IDLE }),
            { kind: "switch", target: "Tenant.b" });
        assert.deepEqual(planTenantSwitch({ current: undefined, target: "Tenant.b", block: undefined, state: TENANT_SWITCH_IDLE }),
            { kind: "switch", target: "Tenant.b" });
        // After a failure a new tap tries again.
        assert.deepEqual(planTenantSwitch({ current: "Tenant.a", target: "Tenant.b", block: undefined, state: { kind: "failed", target: "Tenant.b", message: "x" } }),
            { kind: "switch", target: "Tenant.b" });
    });

    it("does nothing for the active tenant, while blocked or while switching", () => {
        assert.deepEqual(planTenantSwitch({ current: "Tenant.a", target: "Tenant.a", block: undefined, state: TENANT_SWITCH_IDLE }), { kind: "noop" });
        assert.deepEqual(planTenantSwitch({ current: "Tenant.a", target: "Tenant.b", block: "run", state: TENANT_SWITCH_IDLE }), { kind: "blocked", block: "run" });
        assert.deepEqual(planTenantSwitch({ current: "Tenant.a", target: "Tenant.b", block: "page", state: TENANT_SWITCH_IDLE }), { kind: "blocked", block: "page" });
        assert.deepEqual(planTenantSwitch({ current: "Tenant.a", target: "Tenant.b", block: undefined, state: { kind: "switching", target: "Tenant.b" } }), { kind: "busy" });
    });
});

describe("reconcileTenant", () => {
    it("picks the first tenant when none or a stale one is set, like the web", () => {
        assert.equal(reconcileTenant(undefined, LIST), "Tenant.a");
        assert.equal(reconcileTenant("Tenant.gone", LIST), "Tenant.a");
    });

    it("keeps a listed tenant and does nothing without a list", () => {
        assert.equal(reconcileTenant("Tenant.b", LIST), undefined);
        assert.equal(reconcileTenant(undefined, { kind: "loaded", tenants: [] }), undefined);
        assert.equal(reconcileTenant("Tenant.x", { kind: "forbidden" }), undefined);
        assert.equal(reconcileTenant(undefined, { kind: "unknown" }), undefined);
        assert.equal(reconcileTenant(undefined, { kind: "failed" }), undefined);
    });
});

describe("reconcileAttemptKey", () => {
    it("tells a later stale tenant apart from an earlier one with the same replacement", () => {
        assert.equal(reconcileAttemptKey(undefined, "Tenant.a"), "->Tenant.a");
        assert.equal(reconcileAttemptKey("Tenant.b", "Tenant.a"), "Tenant.b->Tenant.a");
        assert.notEqual(reconcileAttemptKey(undefined, "Tenant.a"), reconcileAttemptKey("Tenant.b", "Tenant.a"));
    });
});
