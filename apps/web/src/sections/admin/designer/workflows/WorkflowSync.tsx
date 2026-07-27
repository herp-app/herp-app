import type { IWorkflow } from 'herp-types';
import { useEffect, useMemo, useRef } from 'react';
import { isEqual } from 'lodash';
import { useChange, useDesignerSave, useSavedSnapshot, useSaveVersion } from '../_shared/save/DesignerSave';
import { newTempHid, type TempHid } from '../_shared/save/references';
import { useWorkflowEdges, useWorkflowMeta, useWorkflowNodes } from './WorkflowDesignerContext';
import { fromReactFlow } from './workflowMapping';

/**
 * Side-effect-only bridge between the designer state and DesignerSave
 * (mirrors ViewSync): serializes {nodes, edges, meta} to the wire `IWorkflow`
 * on every change and pushes ONE whole-doc ChangeOp — `update` against the
 * loaded hid, or `create` under a stable tempHid for a brand-new workflow.
 * Consecutive pushes collapse in the change-set, so no extra debounce is
 * needed. After a successful save the baseline rolls forward (via
 * `useSaveVersion`) so the pending-changes counter drops back to zero.
 */
export default function WorkflowSync({ hid }: { hid?: string }) {
    const nodes = useWorkflowNodes();
    const edges = useWorkflowEdges();
    const meta = useWorkflowMeta();
    const { pushChange, removeChange } = useDesignerSave();
    const saveVersion = useSaveVersion();

    const current = useMemo<IWorkflow>(() => fromReactFlow(nodes, edges, meta), [nodes, edges, meta]);

    // The change-detection baseline: the first serialized snapshot (the
    // loaded workflow round-tripped through the mapping, or the empty new
    // workflow). Rolls forward to the just-saved snapshot after each save.
    const baselineRef = useRef<IWorkflow>(current);
    const currentRef = useRef<IWorkflow>(current);
    currentRef.current = current;

    // Stable tempHid for the create op of a brand-new workflow.
    const tempHidRef = useRef<TempHid | null>(null);
    if (!hid && tempHidRef.current === null) {
        tempHidRef.current = newTempHid('workflow');
    }

    const opKey = hid ?? tempHidRef.current ?? '';
    const pendingOp = useChange('workflow', opKey);
    const savedData = useSavedSnapshot<Omit<IWorkflow, '_hid'>>('workflow', opKey);

    const savedVersionRef = useRef(saveVersion);
    useEffect(() => {
        if (saveVersion === savedVersionRef.current) return;
        savedVersionRef.current = saveVersion;
        if (savedData !== undefined) {
            // Baseline = what actually reached the backend (the save-time op
            // snapshot) — NOT the live state, which may already contain
            // edits made while the save request was in flight; those must
            // stay dirty and be re-pushed. Re-add the local `_hid` carrier
            // (the saved snapshot strips it, fromReactFlow keeps it) so
            // isEqual stays like-for-like.
            baselineRef.current = { ...savedData, _hid: currentRef.current._hid } as IWorkflow;
        }
        // else: keep the previous baseline — worst case a redundant
        // whole-doc re-push (dirty flag stays on), never a dropped edit.
    }, [saveVersion, savedData]);

    useEffect(() => {
        const pendingData = pendingOp && pendingOp.kind !== 'delete' ? pendingOp.data : undefined;
        if (isEqual(current, baselineRef.current)) {
            // Back at the baseline (e.g. undo-all): retract the now-pointless
            // pending op so the Save button disables again instead of
            // re-sending unchanged data (or POSTing an empty new workflow).
            if (pendingData !== undefined) removeChange('workflow', opKey);
            return;
        }
        if (pendingData !== undefined && isEqual(pendingData, current)) return;
        if (hid) {
            pushChange({ type: 'workflow', op: { kind: 'update', hid, data: current } });
        } else if (tempHidRef.current) {
            pushChange({ type: 'workflow', op: { kind: 'create', tempHid: tempHidRef.current, data: current } });
        }
    }, [current, pendingOp, hid, opKey, pushChange, removeChange]);

    return null;
}
