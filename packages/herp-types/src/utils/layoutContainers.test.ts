import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    containerPlacementViolations,
    containerSlotKey,
    containerSlotsOf,
    isContainerElement,
    parseContainerSlotKey,
    resolvePlacementSlots,
} from "./layoutContainers.js";
import { slotElementVariantKey } from "../ILayout.js";
import type { ILayoutSlotMapping } from "../ILayout.js";

/**
 * @file Specs of the container placements: a placement can hold other placements (a card placed in
 * a slot, the fields inside it). The registry names the inner slots of every container kind, a
 * child points at its container by `parent: { placement, slot }`. The rule: the parent is a
 * placement of the same list, is a container, names one of its inner slots, and nests only one level.
 * A placement that breaks the rule stays in its own slot.
 */

const CARD = "Item.6b10000000000000000000a1";
const OTHER_CARD = "Item.6b10000000000000000000a2";
const FIELD = "Item.6b10000000000000000000b1";

const card = (id: string, slotId = "main", parent?: ILayoutSlotMapping["parent"]): ILayoutSlotMapping => ({
    _hid: id, slotId, element: { fieldset: { label: "Address", variant: "card" } }, ...(parent ? { parent } : {}),
});
const field = (id: string, slotId = "main", parent?: ILayoutSlotMapping["parent"]): ILayoutSlotMapping => ({
    _hid: id, slotId, element: { field: { fieldReference: "Field__string.6b10000000000000000000c1" } }, ...(parent ? { parent } : {}),
});

describe("container registry", () => {
    it("knows the fieldset as a container with one inner slot", () => {
        assert.deepEqual(containerSlotsOf({ fieldset: { label: "A" } }), ["content"]);
        assert.equal(isContainerElement({ fieldset: { label: "A" } }), true);
    });

    it("knows every other element as no container", () => {
        assert.deepEqual(containerSlotsOf({ field: { fieldReference: "Field__string.6b10000000000000000000c1" } }), []);
        assert.equal(isContainerElement({ text: { body: "x" } }), false);
        assert.equal(isContainerElement(undefined), false);
    });

    it("reads the fieldset as a variant of the slot element", () => {
        assert.equal(slotElementVariantKey({ fieldset: { label: "A" } }), "fieldset");
    });

    it("names the inner slot of a container by the container's id and the slot", () => {
        assert.equal(containerSlotKey(CARD, "content"), `${CARD}/content`);
    });

    it("reads the container and the inner slot back from such a key", () => {
        assert.deepEqual(parseContainerSlotKey(`${CARD}/content`), { placement: CARD, slot: "content" });
        assert.equal(parseContainerSlotKey("main"), undefined);
        assert.equal(parseContainerSlotKey("header-chips"), undefined);
        assert.equal(parseContainerSlotKey(`${CARD}/`), undefined);
    });
});

describe("container placement rule", () => {
    it("accepts a field inside a card", () => {
        assert.deepEqual(containerPlacementViolations([card(CARD), field(FIELD, "main", { placement: CARD, slot: "content" })]), []);
    });

    it("refuses a parent that is not in the list", () => {
        const violations = containerPlacementViolations([field(FIELD, "main", { placement: CARD, slot: "content" })]);
        assert.deepEqual(violations, [{ index: 0, placement: FIELD, reason: "missingParent" }]);
    });

    it("refuses a parent that is no container", () => {
        const violations = containerPlacementViolations([field(OTHER_CARD), field(FIELD, "main", { placement: OTHER_CARD, slot: "content" })]);
        assert.deepEqual(violations, [{ index: 1, placement: FIELD, reason: "notContainer" }]);
    });

    it("refuses an inner slot the container does not have", () => {
        const violations = containerPlacementViolations([card(CARD), field(FIELD, "main", { placement: CARD, slot: "left" })]);
        assert.deepEqual(violations, [{ index: 1, placement: FIELD, reason: "unknownSlot" }]);
    });

    it("refuses a container inside a container (one level for now)", () => {
        const violations = containerPlacementViolations([card(CARD), card(OTHER_CARD, "main", { placement: CARD, slot: "content" })]);
        assert.deepEqual(violations, [{ index: 1, placement: OTHER_CARD, reason: "nested" }]);
    });

    it("refuses a placement inside a card that sits in a card itself", () => {
        const slots = [
            card(CARD),
            card(OTHER_CARD, "main", { placement: CARD, slot: "content" }),
            field(FIELD, "main", { placement: OTHER_CARD, slot: "content" }),
        ];
        assert.deepEqual(containerPlacementViolations(slots).map((v) => [v.index, v.reason]), [[1, "nested"], [2, "nested"]]);
    });

    it("ignores an empty parent", () => {
        assert.deepEqual(containerPlacementViolations([field(FIELD, "main", null)]), []);
    });
});

describe("where a placement renders", () => {
    it("puts a child into the inner slot of its card, in the card's outer slot", () => {
        const resolved = resolvePlacementSlots([card(CARD, "side"), field(FIELD, "side", { placement: CARD, slot: "content" })]);
        assert.deepEqual(resolved, [
            { slotKey: "side", outerSlotId: "side" },
            { slotKey: `${CARD}/content`, outerSlotId: "side" },
        ]);
    });

    it("follows the card when the child's own slot id is out of date", () => {
        const resolved = resolvePlacementSlots([card(CARD, "side"), field(FIELD, "main", { placement: CARD, slot: "content" })]);
        assert.deepEqual(resolved[1], { slotKey: `${CARD}/content`, outerSlotId: "side" });
    });

    it("keeps a placement that breaks the rule in its own slot", () => {
        const resolved = resolvePlacementSlots([field(FIELD, "main", { placement: CARD, slot: "content" })]);
        assert.deepEqual(resolved, [{ slotKey: "main", outerSlotId: "main" }]);
    });
});
