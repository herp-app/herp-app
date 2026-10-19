import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IMobileTrigger } from "herp-types";
import {
    activeTenant,
    displayName,
    formatDay,
    groupTriggers,
    hostOf,
    initials,
    otherTenantHids,
    parseTenantList,
    recordLabel,
    tenantLookupAfterFailure,
    triggerKey,
    type TenantLookup,
} from "./homeModel";

/**
 * @file Tests of homeModel: card grouping and keys, user display name and initials, day and host
 * formatting, record labels, tenant list parsing, active tenant label, lookup after a failure
 * and the other tenants' hids.
 */

function card(label: string, group?: string, trigger?: string): IMobileTrigger {
    return { workflow: `Workflow.${label}`, label, ...(group !== undefined ? { group } : {}), ...(trigger ? { trigger } : {}) };
}

describe("groupTriggers", () => {
    it("lists ungrouped cards first, then groups in server order", () => {
        const groups = groupTriggers([card("a", "Stock"), card("b"), card("c", "Orders"), card("d", " Stock "), card("e", "  ")]);
        assert.deepEqual(groups.map((group) => group.group), [undefined, "Stock", "Orders"]);
        assert.deepEqual(groups[0]!.triggers.map((trigger) => trigger.label), ["b", "e"]);
        assert.deepEqual(groups[1]!.triggers.map((trigger) => trigger.label), ["a", "d"]);
    });

    it("has no ungrouped section without ungrouped cards", () => {
        assert.deepEqual(groupTriggers([card("a", "X")]).map((group) => group.group), ["X"]);
        assert.deepEqual(groupTriggers([]), []);
    });

    it("keys cards by workflow and trigger key", () => {
        assert.equal(triggerKey(card("a")), "Workflow.a#");
        assert.equal(triggerKey(card("a", undefined, "scan")), "Workflow.a#scan");
    });
});

describe("user labels", () => {
    it("prefers the real name", () => {
        assert.equal(displayName({ realName: "Ada Lovelace", username: "ada" }), "Ada Lovelace");
        assert.equal(displayName({ username: "ada" }), "ada");
        assert.equal(displayName(undefined), "Account");
    });

    it("builds initials", () => {
        assert.equal(initials({ realName: "Ada King Lovelace" }), "AL");
        assert.equal(initials({ username: "j.hoffmann" }), "JH");
        assert.equal(initials({ username: "admin" }), "AD");
        assert.equal(initials(undefined), "?");
    });
});

describe("formatting", () => {
    it("formats days and hosts", () => {
        assert.equal(formatDay("2027-01-15T10:00:00.000Z").endsWith("2027"), true);
        assert.equal(formatDay("soon"), "soon");
        assert.equal(hostOf("http://192.168.0.5:5050"), "192.168.0.5:5050");
        assert.equal(hostOf("https://herp.his"), "herp.his");
    });
});

const ASSET = "Content__system__assets.0123456789abcdef01234567";

describe("recordLabel", () => {
    it("uses the core's _label and never a field of its own choice", () => {
        assert.equal(recordLabel({ _hid: "Tenant.b", _label: " Branch B " }), "Branch B");
        assert.equal(recordLabel({ _hid: "Tenant.b", title: "Branch B", name: "b" }), "Unnamed");
        assert.equal(recordLabel({ _hid: "Tenant.b", _label: "  " }), "Unnamed");
        assert.equal(recordLabel({ _label: 42 }), "Unnamed");
        assert.equal(recordLabel(undefined), "Unnamed");
    });
});

describe("parseTenantList", () => {
    it("reduces rows to hid, label and logo", () => {
        const options = parseTenantList({
            data: [
                { _hid: "Tenant.b", _label: "Branch B", logo: ASSET },
                { _hid: "Tenant.c", title: "C", logo: { _hid: ASSET, filename: "c.png" } },
                { _hid: "Tenant.d", logo: "not a hid" },
            ],
            length: 3,
        });
        assert.deepEqual(options, [
            { hid: "Tenant.b", label: "Branch B", logo: ASSET },
            { hid: "Tenant.c", label: "Unnamed", logo: ASSET },
            { hid: "Tenant.d", label: "Unnamed", logo: undefined },
        ]);
    });

    it("drops rows without a hid and duplicates, and survives junk", () => {
        assert.deepEqual(parseTenantList({ data: [null, 3, { _label: "x" }, { _hid: "Tenant.b" }, { _hid: "Tenant.b", _label: "again" }] }),
            [{ hid: "Tenant.b", label: "Unnamed", logo: undefined }]);
        assert.deepEqual(parseTenantList(undefined), []);
        assert.deepEqual(parseTenantList({ data: "x" }), []);
    });
});

describe("activeTenant", () => {
    const lookup: TenantLookup = { kind: "loaded", tenants: [{ hid: "Tenant.b", label: "Branch B", logo: ASSET }, { hid: "Tenant.c", label: "Unnamed", logo: undefined }] };

    it("names the session's tenant from the list", () => {
        assert.deepEqual(activeTenant("Tenant.b", lookup), { label: "Branch B", logo: ASSET });
        assert.deepEqual(activeTenant("Tenant.c", lookup), { label: "Unnamed", logo: undefined });
    });

    it("never shows the hid", () => {
        assert.deepEqual(activeTenant(undefined, lookup), { label: "Default tenant", logo: undefined });
        assert.deepEqual(activeTenant(undefined, { kind: "forbidden" }), { label: "Default tenant", logo: undefined });
        assert.deepEqual(activeTenant("Tenant.x", { kind: "forbidden" }), { label: "Unnamed", logo: undefined });
        assert.deepEqual(activeTenant("Tenant.x", lookup), { label: "Unnamed", logo: undefined });
        assert.deepEqual(activeTenant("Tenant.x", { kind: "unknown" }), { label: "Tenant", logo: undefined });
        assert.deepEqual(activeTenant("Tenant.x", { kind: "failed" }), { label: "Unnamed", logo: undefined });
        assert.deepEqual(activeTenant(undefined, { kind: "failed" }), { label: "Default tenant", logo: undefined });
    });
});

describe("tenantLookupAfterFailure", () => {
    const lookup: TenantLookup = { kind: "loaded", tenants: [{ hid: "Tenant.b", label: "Branch B", logo: undefined }] };

    it("keeps a shown list, says forbidden on 403 and failed otherwise", () => {
        assert.equal(tenantLookupAfterFailure(lookup, false), lookup);
        assert.deepEqual(tenantLookupAfterFailure(lookup, true), { kind: "forbidden" });
        assert.deepEqual(tenantLookupAfterFailure({ kind: "unknown" }, false), { kind: "failed" });
        assert.deepEqual(tenantLookupAfterFailure({ kind: "forbidden" }, false), { kind: "failed" });
        assert.deepEqual(tenantLookupAfterFailure({ kind: "failed" }, true), { kind: "forbidden" });
    });
});

describe("otherTenantHids", () => {
    it("lists the other loaded tenants", () => {
        const lookup: TenantLookup = { kind: "loaded", tenants: [{ hid: "Tenant.a", label: "A", logo: undefined }, { hid: "Tenant.b", label: "B", logo: undefined }] };
        assert.deepEqual(otherTenantHids("Tenant.a", lookup), ["Tenant.b"]);
        assert.deepEqual(otherTenantHids(undefined, lookup), ["Tenant.a", "Tenant.b"]);
        assert.deepEqual(otherTenantHids("Tenant.a", { kind: "unknown" }), []);
        assert.deepEqual(otherTenantHids("Tenant.a", { kind: "failed" }), []);
    });
});
