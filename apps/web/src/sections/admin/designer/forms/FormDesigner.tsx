import type { IForm } from 'herp-types';
import { useEffect, useMemo, type Ref } from 'react';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import useConfiguration from '../../../../utils/useConfiguration';
import { useDataContextById } from '../../../../app/dataContext/DataContext';
import { DesignerSave, type DesignerSaveRef } from '../_shared/save/DesignerSave';
import DesignerDebugPanel from '../_shared/save/DesignerDebugPanel';
import type { SaveAction } from '../_shared/save/DesignerSaveModal';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { SelectionProvider } from '../_shared/SelectionContext';
import type { DesignerChange } from '../_shared/save/references';
import { FieldResolverProvider, useFieldResolver } from '../_shared/field/FieldResolver';
import { normalizeForResolver } from '../_shared/field/normalizeForResolver';
import { FormDesignerInner } from './FormDesignerInner';
import useMenuQuickCreateAction from '../menus/useMenuQuickCreateAction';

/**
 * New-architecture FormDesigner (per DESIGNER_STRUCTURE.md).
 *
 * Composition:
 *
 *   <DesignerSave>
 *     <HistoryProvider>
 *       <SelectionProvider>
 *         <FieldResolverProvider>      // P4 — hid→IField/IFieldWidget map
 *           <FormDesignerLoader> normalizes the loaded form at the
 *           DataLoader boundary: embedded sub-fields/widgets register
 *           into the resolver, the in-memory tree carries hid-strings only.
 *           <LayoutDesigner data={form.layouts[main].layout}>
 *             <ElementPlacer initialElements={…} initialSlotAssignments={…}>
 *               <FormDesignerEditor /> // tabs + canvas + sidebar
 *             </ElementPlacer>
 *           </LayoutDesigner>
 *         </FieldResolverProvider>
 *       </SelectionProvider>
 *     </HistoryProvider>
 *   </DesignerSave>
 */

export interface FormDesignerProps {
    /** Hid of the form to edit. When omitted, the designer falls back to
     *  the `contentId` from the surrounding `DataContext` — which is how
     *  the AdminRouting mounts it (`<FormDesigner />` without props). */
    hid?: string;
    /** Optional preloaded form (skips internal fetch). */
    form?: IForm;
    /** When true, save dispatches log instead of hitting the backend. */
    dryRun?: boolean;
    /** Subscribe to all DesignerSave change-set updates. */
    onChange?: (changes: DesignerChange[]) => void;
    /** Imperative access to the session's DesignerSave (save / getChanges /
     *  getStoreState). Embedded hosts (workflow inline form) use it to
     *  serialize the session instead of persisting via REST. */
    saveRef?: Ref<DesignerSaveRef>;
    /** Hide the toolbar Save button + SaveModal (and the Cmd+S shortcut).
     *  For embedded sessions whose host owns the apply/cancel lifecycle —
     *  nothing may be persisted through the designer's own save UI. */
    hideSave?: boolean;
    /** Post-save actions offered in the success step of the SaveModal.
     *  Filtered by each action's own `isAvailable(results)` before display. */
    saveActions?: SaveAction[];
}

export default function FormDesigner({
    hid: hidProp, form: formProp, dryRun, onChange, saveRef, hideSave, saveActions,
}: FormDesignerProps) {
    const ctxId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;
    const hid = hidProp ?? ctxId;
    if (!hid) return <LoadingConfiguration />;
    return (
        // Provider order matters: the DesignerStore must wrap DesignerSave
        // so the latter can forward field/widget writes into the store.
        // See DesignerSave.pushChange / .save() for the bridge logic.
        <FieldResolverProvider>
            <DesignerSave dryRun={dryRun} onChange={onChange} saveRef={saveRef}>
                <HistoryProvider>
                    <SelectionProvider>
                        <FormDesignerLoader hid={hid} formProp={formProp} saveActions={saveActions} hideSave={hideSave} />
                    </SelectionProvider>
                </HistoryProvider>
                {import.meta.env.DEV && <DesignerDebugPanel />}
            </DesignerSave>
        </FieldResolverProvider>
    );
}

// ── Data loader ────────────────────────────────────────────────────

function FormDesignerLoader({
    hid, formProp, saveActions, hideSave,
}: {
    hid: string;
    formProp?: IForm;
    saveActions?: SaveAction[];
    hideSave?: boolean;
}) {
    const formQuery = useConfiguration<IForm>(formProp ? undefined : `/forms/${hid}`);
    const rawForm = formProp ?? formQuery.data;
    const resolver = useFieldResolver();

    // P4: walk the loaded form once, extract embedded sub-fields/widgets
    // into the resolver, and hand the normalized (hid-string) form down to
    // the rest of the designer. Memoized on the raw form reference so the
    // walk runs only on initial load / form-prop swap.
    const normalized = useMemo(() => {
        if (!rawForm) return undefined;
        return normalizeForResolver(rawForm);
    }, [rawForm]);

    useEffect(() => {
        if (!normalized || !resolver) return;
        // P4: install the loaded fields/widgets as the BASELINE. Subsequent
        // edits via setField/setWidget mutate `current`; the diff (current
        // vs baseline) is the save-plan.
        resolver.setBaseline(normalized.fields, normalized.widgets);
    }, [normalized, resolver]);

    // Always offer "Create menu entry" after a successful save. Forms are
    // typically referenced via the `edit` action arm (menu opens the form
    // in edit mode for the content record carried by the route).
    const { saveAction: menuQuickCreateAction, modal: menuQuickCreateModal } = useMenuQuickCreateAction({
        linkHid: normalized ? String(normalized.value._hid) : '',
        actionKind: 'edit',
        bundle: String(normalized?.value.bundle ?? ''),
        suggestedLabel: normalized?.value.label,
    });
    const mergedActions = [
        ...(saveActions ?? []),
        menuQuickCreateAction,
    ];

    if (!normalized) return <LoadingConfiguration />;
    return <>
        <FormDesignerInner form={normalized.value} saveActions={mergedActions} hideSave={hideSave} />
        {menuQuickCreateModal}
    </>;
}
