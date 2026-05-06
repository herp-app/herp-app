import type { IForm } from 'herp-types';
import LoadingConfiguration from '../../../../../ui/loadingIndicators/LoadingConfiguration';
import useConfiguration from '../../../../../utils/useConfiguration';
import { DesignerSave } from '../DesignerSave';
import type { SaveAction } from '../DesignerSaveModal';
import { HistoryProvider } from '../HistoryProvider';
import { SelectionProvider } from '../SelectionContext';
import type { DesignerChange } from '../references';
import { FormDesignerInner } from './FormDesignerInner';

/**
 * New-architecture FormDesigner (per DESIGNER_STRUCTURE.md).
 *
 * Composition:
 *
 *   <DesignerSave>
 *     <HistoryProvider>
 *       <SelectionProvider>
 *         <LayoutDesigner data={form.layouts[main].layout}>
 *           <ElementPlacer initialElements={…} initialSlotAssignments={…}>
 *             <FormDesignerEditor /> // tabs + canvas + sidebar
 *           </ElementPlacer>
 *         </LayoutDesigner>
 *       </SelectionProvider>
 *     </HistoryProvider>
 *   </DesignerSave>
 */

export interface FormDesignerProps {
    /** Hid of the form to edit. */
    hid: string;
    /** Optional preloaded form (skips internal fetch). */
    form?: IForm;
    /** When true, save dispatches log instead of hitting the backend. */
    dryRun?: boolean;
    /** Subscribe to all DesignerSave change-set updates. */
    onChange?: (changes: DesignerChange[]) => void;
    /** Post-save actions offered in the success step of the SaveModal.
     *  Filtered by each action's own `isAvailable(results)` before display. */
    saveActions?: SaveAction[];
}

export default function FormDesigner({
    hid, form: formProp, dryRun, onChange, saveActions,
}: FormDesignerProps) {
    return (
        <DesignerSave dryRun={dryRun} onChange={onChange}>
            <HistoryProvider>
                <SelectionProvider>
                    <FormDesignerLoader hid={hid} formProp={formProp} saveActions={saveActions} />
                </SelectionProvider>
            </HistoryProvider>
        </DesignerSave>
    );
}

// ── Data loader ────────────────────────────────────────────────────

function FormDesignerLoader({
    hid, formProp, saveActions,
}: {
    hid: string;
    formProp?: IForm;
    saveActions?: SaveAction[];
}) {
    const formQuery = useConfiguration<IForm>(formProp ? undefined : `/forms/${hid}`);
    const form = formProp ?? formQuery.data;
    if (!form) return <LoadingConfiguration />;
    return <FormDesignerInner form={form} saveActions={saveActions} />;
}
