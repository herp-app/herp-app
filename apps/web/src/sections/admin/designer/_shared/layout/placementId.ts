import { randomUuid } from "herp-types/utils";

/**
 * Collision-free id for a placed layout element. Used by every placement-id
 * call site — the layout seed loop, all palette-drop branches, and the
 * ElementPlacer's default drop — so no two sites can ever clash.
 *
 * Replaces the old per-branch `placed-<kind>-N` prefix conventions, which
 * relied on each new drop branch remembering to pick a prefix distinct from
 * the seed loop's `placed-N` (see the "Placement id space shared" entry in
 * notes/BUG_BACKLOG.md). A single random generator removes that footgun.
 */
export function newPlacementId(): string {
    return `placed-${randomUuid()}`;
}
