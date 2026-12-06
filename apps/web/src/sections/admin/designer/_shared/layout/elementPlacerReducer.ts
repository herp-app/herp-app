import type { ILayoutRegion } from 'herp-types';
import { parseContainerSlotKey } from 'herp-types/utils';

/**
 * @file Slot walkers of the element placer: the slot ids of a layout tree, slot renames between two
 * trees, and the slot assignments re-mapped onto a changed tree, so placements stay in their slots
 * when the layout changes (renames, removals). Every region-bearing element (region, tabs,
 * collapse, fieldset, wrapper, fixToTop, pageArea) is walked. The inner slots of placed cards are
 * kept through a re-map.
 */

// ── Layout slot extraction ───────────────────────────────────────────

/** Recursively collect all slot IDs from a layout region tree */
export function collectSlotIds(region: ILayoutRegion): string[] {
    const ids: string[] = [];
    for (const el of region.elements ?? []) {
        if ('slot' in el) {
            ids.push(el.slot.id);
        } else if ('region' in el) {
            ids.push(...collectSlotIds(el.region));
        } else if ('tabs' in el) {
            for (const tab of el.tabs.props.tabs) {
                ids.push(...collectSlotIds(tab.region));
            }
        } else if ('collapse' in el) {
            ids.push(...collectSlotIds(el.collapse.props.region));
        } else if ('fieldset' in el) {
            ids.push(...collectSlotIds(el.fieldset.props.region));
        } else if ('wrapper' in el) {
            ids.push(...collectSlotIds(el.wrapper.props.region));
        } else if ('fixToTop' in el) {
            ids.push(...collectSlotIds(el.fixToTop.props.region));
        } else if ('pageArea' in el) {
            ids.push(...collectSlotIds(el.pageArea.props.region));
        }
    }
    return ids;
}

/**
 * Recursively collect slot IDs keyed by their structural path. Used to detect
 * slot renames vs. genuine deletions: a slot at the same path in old and new
 * root with a different `id` is a rename (not an add+remove).
 */
export function collectSlotIdsByPath(region: ILayoutRegion, prefix = 'root'): Map<string, string> {
    const result = new Map<string, string>();
    (region.elements ?? []).forEach((el, i) => {
        const elPath = `${prefix}.elements[${i}]`;
        if ('slot' in el) {
            result.set(`${elPath}.slot`, el.slot.id);
        } else if ('region' in el) {
            for (const [k, v] of collectSlotIdsByPath(el.region, `${elPath}.region`)) {
                result.set(k, v);
            }
        } else if ('tabs' in el) {
            el.tabs.props.tabs.forEach((tab, ti) => {
                for (const [k, v] of collectSlotIdsByPath(tab.region, `${elPath}.tabs.props.tabs[${ti}].region`)) {
                    result.set(k, v);
                }
            });
        } else if ('collapse' in el) {
            for (const [k, v] of collectSlotIdsByPath(el.collapse.props.region, `${elPath}.collapse.props.region`)) {
                result.set(k, v);
            }
        } else if ('fieldset' in el) {
            for (const [k, v] of collectSlotIdsByPath(el.fieldset.props.region, `${elPath}.fieldset.props.region`)) {
                result.set(k, v);
            }
        } else if ('wrapper' in el) {
            for (const [k, v] of collectSlotIdsByPath(el.wrapper.props.region, `${elPath}.wrapper.props.region`)) {
                result.set(k, v);
            }
        } else if ('fixToTop' in el) {
            for (const [k, v] of collectSlotIdsByPath(el.fixToTop.props.region, `${elPath}.fixToTop.props.region`)) {
                result.set(k, v);
            }
        } else if ('pageArea' in el) {
            for (const [k, v] of collectSlotIdsByPath(el.pageArea.props.region, `${elPath}.pageArea.props.region`)) {
                result.set(k, v);
            }
        }
    });
    return result;
}

/**
 * Compute slot renames by diffing path-keyed slot ID maps from prev → next.
 * For each path present in BOTH trees with a different ID, emit a rename
 * `oldId → newId`. Returns an empty record if nothing changed.
 *
 * Heuristic: stable for plain slot renames. Inserting/removing a slot shifts
 * the paths of all following slots, which puts an EXISTING id at a compared
 * path — that is a move, not a rename, so a pair only counts when the old id
 * vanished from the tree AND the new id did not exist before. Concurrent
 * rename + reorder of the same slot is detected as remove+add (the path
 * itself shifts) and falls back to the "last slot" handling — acceptable for
 * the rare combined-edit case.
 */
export function computeSlotRenames(
    prev: ILayoutRegion,
    next: ILayoutRegion,
): Record<string, string> {
    const prevByPath = collectSlotIdsByPath(prev);
    const nextByPath = collectSlotIdsByPath(next);
    const prevIds = new Set(prevByPath.values());
    const nextIds = new Set(nextByPath.values());
    const renames: Record<string, string> = {};
    for (const [path, prevId] of prevByPath) {
        const nextId = nextByPath.get(path);
        if (nextId === undefined || nextId === prevId) continue;
        if (nextIds.has(prevId) || prevIds.has(nextId)) continue;
        renames[prevId] = nextId;
    }
    return renames;
}

/**
 * Re-map slot assignments when layout changes. With an explicit `renames` map
 * (typically produced by `computeSlotRenames`), renamed slot IDs are
 * migrated to their new ID. Slots truly removed from the layout fall back to
 * the last remaining slot. The inner slots of placed cards (`<card id>/content`) stay as they are.
 */
export function remapSlotAssignments(
    oldAssignments: Record<string, string[]>,
    newRoot: ILayoutRegion,
    renames: Record<string, string> = {},
): Record<string, string[]> {
    const newSlotIds = collectSlotIds(newRoot);
    if (newSlotIds.length === 0) return {};

    const lastSlotId = newSlotIds[newSlotIds.length - 1];
    const result: Record<string, string[]> = {};

    for (const [oldSlotId, elementIds] of Object.entries(oldAssignments)) {
        // The inner slot of a placed card is no slot of the layout: it goes with its card.
        if (parseContainerSlotKey(oldSlotId)) {
            result[oldSlotId] = [...(result[oldSlotId] ?? []), ...elementIds];
            continue;
        }
        const targetId = renames[oldSlotId] ?? oldSlotId;
        if (newSlotIds.includes(targetId)) {
            result[targetId] = [...(result[targetId] ?? []), ...elementIds];
        } else {
            result[lastSlotId] = [...(result[lastSlotId] ?? []), ...elementIds];
        }
    }

    return result;
}
