import { randomUuid } from "herp-types/utils";

/**
 * @file Creates collision-free ids for placed layout elements.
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
