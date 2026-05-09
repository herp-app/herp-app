import { collectRefs, isTempHid, type DesignerChange, type ResourceType } from './references';

/**
 * Walk the change-set and collect every pending `create` op rooted at
 * `(type, hid)` plus its embedded resource creates (sub-fields, widgets,
 * recursively). Used when undoing a just-added placement — the user's
 * mental model is "this never existed", so we cancel the field create AND
 * any sub-resources that were created alongside it.
 *
 * `isTempHid` gates entry: existing (real-hid) placements aren't cancelled,
 * because they pre-date the session and just need to come off the canvas
 * (the placement removal does that on its own).
 *
 * Recursion uses `collectRefs`, which already follows the resource's
 * `REFERENCES` paths (recursive ones — `field.fields[]`, `field.items` —
 * descend into nested resources). Visited-set keeps cycles safe.
 */
export function collectTempCreatesToCancel(
    type: ResourceType,
    hid: string,
    changes: DesignerChange[],
): Array<{ type: ResourceType; hid: string }> {
    const toCancel: Array<{ type: ResourceType; hid: string }> = [];
    const visited = new Set<string>();
    // Index creates by tempHid for fast lookup. Multiple types could in
    // theory share a tempHid; in practice tempHids are namespaced
    // (`__tmp_field_*`, `__tmp_inputWidget_*`, …) so a single map suffices.
    const createByTempHid = new Map<string, DesignerChange>();
    for (const change of changes) {
        if (change.op.kind !== 'create') continue;
        createByTempHid.set(change.op.tempHid, change);
    }

    function walk(currentType: ResourceType, currentHid: string): void {
        if (!isTempHid(currentHid)) return;
        if (visited.has(currentHid)) return;
        visited.add(currentHid);
        const change = createByTempHid.get(currentHid);
        if (!change || change.type !== currentType) return;
        if (change.op.kind !== 'create') return; // narrow for TS
        toCancel.push({ type: currentType, hid: currentHid });
        // Recurse into every reference the resource carries. `collectRefs`
        // honours `recursive` flags, so a FieldDocument > FieldDocument >
        // FieldString chain returns all three tempHids in one call.
        const refs = collectRefs(currentType, change.op.data);
        for (const refHid of refs) {
            if (!isTempHid(refHid)) continue;
            const refChange = createByTempHid.get(refHid);
            if (!refChange) continue;
            walk(refChange.type, refHid);
        }
    }

    walk(type, hid);
    return toCancel;
}
