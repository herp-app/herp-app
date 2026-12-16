import { newItemHid } from "herp-core";
import { randomUuid } from "herp-types/utils";

/**
 * @file Creates the ids of placed layout elements: the designer-local placement id, and the stable
 * id a new placement is saved under.
 */

/**
 * Collision-free id for a placed layout element. Used by every placement-id
 * call site — the layout seed loop, all palette-drop branches, and the
 * ElementPlacer's default drop — so no two sites can ever clash.
 *
 * Replaces the old per-branch `placed-<kind>-N` prefixes. Each new drop
 * branch had to pick a prefix that differs from the seed loop's `placed-N`,
 * or the ids could clash. A single random generator removes that risk.
 */
export function newPlacementId(): string {
    return `placed-${randomUuid()}`;
}

/**
 * The stable id of a new placement (`Item.<24 hex>`, `PlacedField.itemHid`), in the shape the API
 * mints for a placement saved without one. Made once when the placement is created, so the first
 * save and every later one name the same placement.
 */
export function newPlacementItemHid(): string {
    return newItemHid();
}
