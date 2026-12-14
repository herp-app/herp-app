import type { ILayoutSlotElement, ILayoutSlotMapping, LayoutSlotElementVariantKey } from "../ILayout.js";
import { slotElementVariantKey } from "../ILayout.js";

/**
 * @file Container placements: a placement that holds other placements, e.g. a card placed in a slot
 * with the fields inside it. The registry names the inner slots of every container kind (a card has
 * one, tabs have one per tab), so a new kind is one entry here plus its renderer. A placement sits in
 * a container when its `parent` names the container placement's `_hid` and one of its inner slots. The rule: the parent is
 * a placement of the same list, is a container, has that inner slot, and containers nest one level
 * only (a container sits in no container, a child of a container is no container). A placement that
 * breaks the rule renders in its own slot, as if it had no parent.
 */

type ContainerSlots = { [K in LayoutSlotElementVariantKey]?: (variant: NonNullable<ILayoutSlotElement[K]>) => readonly string[] };

const CONTENT: readonly string[] = ["content"];

/** The inner slots of every container kind, in order, read from the element's settings. Elements
 *  not listed are no containers. A card has one inner slot, tabs have one per tab. */
export const CONTAINER_SLOTS: Readonly<ContainerSlots> = {
    fieldset: () => CONTENT,
    tabs: (tabs) => (tabs.tabs ?? []).map((tab) => tab?.id).filter((id): id is string => typeof id === "string" && id !== ""),
};

const NO_SLOTS: readonly string[] = [];

/** Whether an element kind is a container kind. */
export function isContainerKind(kind: string | undefined | null): boolean {
    return !!kind && Object.prototype.hasOwnProperty.call(CONTAINER_SLOTS, kind);
}

/** The inner slots of a slot element; empty for an element that is no container. */
export function containerSlotsOf(element: ILayoutSlotElement | undefined | null): readonly string[] {
    const kind = slotElementVariantKey(element ?? undefined);
    if (!element || !kind) return NO_SLOTS;
    const slotsOf = CONTAINER_SLOTS[kind] as ((variant: unknown) => readonly string[]) | undefined;
    return slotsOf ? slotsOf(element[kind]) : NO_SLOTS;
}

/** Whether a slot element is a container (also tabs without a tab yet). */
export function isContainerElement(element: ILayoutSlotElement | undefined | null): boolean {
    return isContainerKind(slotElementVariantKey(element ?? undefined));
}

/** The key of a container's inner slot, as renderers and designers address it like a slot id. */
export function containerSlotKey(placementId: string, slot: string): string {
    return `${placementId}/${slot}`;
}

/** The container and inner slot a key of {@link containerSlotKey} names; undefined for any other
 *  key (a slot id of the layout). */
export function parseContainerSlotKey(key: string): { placement: string; slot: string } | undefined {
    const match = /^(Item\.[0-9a-f]{24})\/(.+)$/.exec(key);
    return match ? { placement: match[1], slot: match[2] } : undefined;
}

/** A placement that breaks the container rule: its index in the list, its id and why. */
export type ContainerPlacementViolation = {
    index: number;
    placement: string | undefined;
    reason: "missingParent" | "notContainer" | "unknownSlot" | "nested";
};

function hasParent(mapping: ILayoutSlotMapping | undefined): boolean {
    return !!mapping?.parent && typeof mapping.parent.placement === "string" && mapping.parent.placement !== "";
}

/** Every placement whose `parent` breaks the container rule, in order. */
export function containerPlacementViolations(slots: ReadonlyArray<ILayoutSlotMapping> | undefined | null): ContainerPlacementViolation[] {
    const list = slots ?? [];
    const byId = new Map<string, ILayoutSlotMapping>();
    for (const mapping of list) {
        if (mapping?._hid) byId.set(mapping._hid, mapping);
    }
    const violations: ContainerPlacementViolation[] = [];
    list.forEach((mapping, index) => {
        if (!hasParent(mapping)) return;
        const parent = mapping.parent!;
        const container = byId.get(parent.placement);
        let reason: ContainerPlacementViolation["reason"] | undefined;
        if (!container) reason = "missingParent";
        else if (!isContainerElement(container.element)) reason = "notContainer";
        else if (!containerSlotsOf(container.element).includes(parent.slot)) reason = "unknownSlot";
        else if (hasParent(container) || isContainerElement(mapping.element)) reason = "nested";
        if (reason) violations.push({ index, placement: mapping._hid, reason });
    });
    return violations;
}

/** Where a placement renders: the slot key it fills (its own slot id, or the inner slot of its
 *  container) and the outer slot of the layout it sits in (its container's slot id for a child). */
export type ResolvedPlacementSlot = { slotKey: string; outerSlotId: string };

/** Where every placement of a list renders, by index. A placement that breaks the rule stays in its
 *  own slot; a child follows its container's slot, also when its own `slotId` is out of date. */
export function resolvePlacementSlots(slots: ReadonlyArray<ILayoutSlotMapping> | undefined | null): ResolvedPlacementSlot[] {
    const list = slots ?? [];
    const broken = new Set(containerPlacementViolations(list).map((violation) => violation.index));
    const byId = new Map<string, ILayoutSlotMapping>();
    for (const mapping of list) {
        if (mapping?._hid) byId.set(mapping._hid, mapping);
    }
    return list.map((mapping, index) => {
        if (!hasParent(mapping) || broken.has(index)) {
            return { slotKey: mapping.slotId, outerSlotId: mapping.slotId };
        }
        const parent = mapping.parent!;
        const container = byId.get(parent.placement)!;
        return { slotKey: containerSlotKey(parent.placement, parent.slot), outerSlotId: container.slotId };
    });
}
