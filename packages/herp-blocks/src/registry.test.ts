import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { IPropDefs } from "./props.js";
import { TARGETS } from "./props.js";
import { blockRegistry, blockTypes } from "./blockTypes/index.js";

/**
 * @file Specs of the block registry as data: stable herp-cli hids, known
 * targets, and variant markers the renderer can tell apart.
 */

const entries = Object.entries(blockRegistry).flatMap(([name, entry]) => (entry ? [{ name, entry }] : []));

/** Every property descriptor, nested ones included. */
function allProps(props: IPropDefs): IPropDefs[string][] {
    return Object.values(props).flatMap((def) => [
        def,
        ...(def.of ? [def.of] : []),
        ...(def.props ? allProps(def.props) : []),
        ...Object.values(def.variants ?? {}).flatMap((variant) => allProps(variant.props)),
    ]);
}

describe("block registry", () => {

    it("carries one well-formed hid per block type", () => {
        const hids = entries.map(({ entry }) => entry._hid);
        for (const hid of hids) assert.match(hid, /^BlockDesignerType\.[a-f0-9]{24}$/);
        assert.equal(new Set(hids).size, hids.length);
    });

    it("names only known targets, on blocks and on properties", () => {
        for (const { name, entry } of entries) {
            assert.ok(entry.targets.length > 0, `${name} has no target`);
            for (const target of entry.targets) assert.ok(TARGETS.includes(target), `${name}: ${target}`);
            for (const def of allProps(entry.props)) {
                for (const target of def.targets ?? []) assert.ok(TARGETS.includes(target), `${name}.${def.label}: ${target}`);
            }
        }
    });

    it("tells variants apart by a marker key each requires", () => {
        for (const def of entries.flatMap(({ entry }) => allProps(entry.props))) {
            for (const [marker, variant] of Object.entries(def.variants ?? {})) {
                assert.equal(variant.props[marker]?.required, true, `marker ${marker}`);
            }
        }
    });

    it("lists a target only where its renderer draws the block", () => {
        assert.deepEqual(blockTypes.text.targets, ["pdf", "mail"]);
        assert.deepEqual(blockTypes.button.targets, ["mail"]);
        assert.deepEqual(blockTypes.markdown.targets, ["mail", "web"]);
        // A QR code is drawn as inline svg, which only the pdf renderer can do.
        assert.deepEqual(blockTypes.qrCode.targets, ["pdf"]);
    });
});
