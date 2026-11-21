import type { ILayoutElement, ILayoutRegion, ILayoutSidebarRail } from "../ILayout.js";
import { layoutChildRegions } from "./layoutPageAreas.js";

/**
 * @file Helpers and the single rule of a layout's sidebar rail. Every rail section is a slot (its
 * id is the slot id), so the slot walkers of the api and the designers see the sections through
 * `layoutSlotRegion`: the layout root with one slot per section in front. The rule
 * (`sidebarRailViolations`): a section id is not empty, unique among the sections and not used by a
 * slot of the layout tree.
 */

/** The ids of the rail's sections (= its slot ids), in order; also of a disabled rail. */
export function sidebarRailSlotIds(sidebarRail: ILayoutSidebarRail | undefined | null): string[] {
    return (sidebarRail?.sections ?? []).map((section) => section?.id).filter((id): id is string => typeof id === "string" && id !== "");
}

/**
 * The layout root as the slot walkers need it: the root with one plain slot per rail section in
 * front of its elements. In front, so the last slot of the layout (the fallback for placements whose
 * slot vanished) stays a slot of the page. A layout without sections returns `root` itself.
 */
export function layoutSlotRegion(root: ILayoutRegion, sidebarRail: ILayoutSidebarRail | undefined | null): ILayoutRegion {
    const ids = sidebarRailSlotIds(sidebarRail);
    if (ids.length === 0) return root;
    const railSlots: ILayoutElement[] = ids.map((id) => ({ slot: { id } }));
    return { ...root, elements: [...railSlots, ...(root?.elements ?? [])] };
}

/** Every slot id of a layout tree (the rail not included), in document order. */
export function layoutTreeSlotIds(region: ILayoutRegion | undefined | null): string[] {
    const ids: string[] = [];
    for (const element of region?.elements ?? []) {
        if (!element || typeof element !== "object") continue;
        if ("slot" in element) {
            if (element.slot?.id) ids.push(element.slot.id);
            continue;
        }
        for (const child of layoutChildRegions(element)) ids.push(...layoutTreeSlotIds(child));
    }
    return ids;
}

/** A rail section that breaks the rule, with its yml-shaped path (e.g. `["sidebarRail","sections",1,"id"]`). */
export type SidebarRailViolation = {
    path: Array<string | number>;
    id: string;
    reason: "empty" | "duplicate" | "slot";
};

/** Every rail section whose id is empty, repeats an earlier section's id or is the id of a slot of
 *  the layout tree, in order. */
export function sidebarRailViolations(root: ILayoutRegion | undefined | null, sidebarRail: ILayoutSidebarRail | undefined | null): SidebarRailViolation[] {
    const treeSlots = new Set(layoutTreeSlotIds(root));
    const seen = new Set<string>();
    const violations: SidebarRailViolation[] = [];
    (sidebarRail?.sections ?? []).forEach((section, index) => {
        const path = ["sidebarRail", "sections", index, "id"];
        const id = typeof section?.id === "string" ? section.id : "";
        if (id === "") {
            violations.push({ path, id, reason: "empty" });
        } else if (seen.has(id)) {
            violations.push({ path, id, reason: "duplicate" });
        } else if (treeSlots.has(id)) {
            violations.push({ path, id, reason: "slot" });
        }
        seen.add(id);
    });
    return violations;
}

/** A section id that is free in the layout (tree slots and sections), derived from `base`
 *  (`base`, `base-2`, `base-3`, …). */
export function freeSidebarRailSectionId(root: ILayoutRegion | undefined | null, sidebarRail: ILayoutSidebarRail | undefined | null, base = "rail-section"): string {
    const used = new Set([...layoutTreeSlotIds(root), ...sidebarRailSlotIds(sidebarRail)]);
    if (!used.has(base)) return base;
    let n = 2;
    while (used.has(`${base}-${n}`)) n++;
    return `${base}-${n}`;
}
