import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { IPropDefs } from "./props.js";
import { CAPABILITIES } from "./props.js";
import { blockRegistry, blockTypes } from "./blockTypes/index.js";
import { align, blockBase, valueFormat } from "./blockTypes/base.js";
import * as surface from "./index.js";

/**
 * @file Specs of the block registry as data: stable herp-cli hids, known
 * capabilities, and variant markers the renderer can tell apart.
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

    it("names its blocks without a namespace, which is left to the blocks of apps", () => {
        for (const { name } of entries) assert.match(name, /^[a-zA-Z0-9_-]+$/);
    });

    it("names no targets, a document type lists the blocks it draws", () => {
        for (const { name, entry } of entries) {
            assert.equal("targets" in entry, false, name);
            for (const def of allProps(entry.props)) assert.equal("targets" in def, false, `${name}.${def.label}`);
        }
    });

    it("asks only for capabilities the package documents", () => {
        const known: readonly string[] = Object.keys(CAPABILITIES);
        for (const { name, entry } of entries) {
            for (const def of allProps(entry.props)) {
                if (def.requires !== undefined) assert.ok(known.includes(def.requires), `${name}.${def.label}: ${def.requires}`);
            }
        }
    });

    it("marks what needs a stylesheet and what needs a round image", () => {
        assert.equal(blockTypes.text.props.className.requires, "stylesheet");
        assert.equal(blockTypes.table.props.rowClass.requires, "stylesheet");
        assert.equal(blockTypes.table.props.columns.props.cell.variants.text.props.className.requires, "stylesheet");
        assert.equal(blockTypes.image.props.round.requires, "roundImage");
        // Everything else is read by every renderer.
        const asking = entries.flatMap(({ entry }) => allProps(entry.props)).filter((def) => def.requires !== undefined);
        assert.deepEqual([...new Set(asking.map((def) => def.label))].sort(), ["CSS class", "Round", "Row class"]);
    });

    it("offers the shared property fragments to apps that describe blocks of their own", () => {
        assert.equal(surface.blockBase, blockBase);
        assert.equal(surface.valueFormat, valueFormat);
        assert.equal(surface.align, align);
    });

    it("tells variants apart by a marker key each requires", () => {
        for (const def of entries.flatMap(({ entry }) => allProps(entry.props))) {
            for (const [marker, variant] of Object.entries(def.variants ?? {})) {
                assert.equal(variant.props[marker]?.required, true, `marker ${marker}`);
            }
        }
    });
});
