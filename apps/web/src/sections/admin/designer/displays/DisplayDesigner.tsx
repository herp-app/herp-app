import type { IDisplay } from 'herp-types';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import useConfiguration from '../../../../utils/useConfiguration';
import { useDataContextById } from '../../../../app/dataContext/DataContext';
import { DesignerSave } from '../_shared/save/DesignerSave';
import type { SaveAction } from '../_shared/save/DesignerSaveModal';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { SelectionProvider } from '../_shared/SelectionContext';
import type { DesignerChange } from '../_shared/save/references';
import { DisplayDesignerInner } from './DisplayDesignerInner';
import { DisplayPreviewProvider } from './DisplayPreviewContext';

/**
 * New-architecture DisplayDesigner. Mirrors `FormDesigner`'s composition
 * (DesignerSave + HistoryProvider + SelectionProvider) but renders a display
 * editor: layout + per-slot field placements, each with an optional
 * display-widget override.
 *
 * Displays don't create fields — the palette only offers existing entity
 * fields. Field-level changes (e.g. `defaultDisplayWidget`) are made via
 * `FieldEdit`, available by selecting the field's placement.
 */

export interface DisplayDesignerProps {
    hid?: string;
    display?: IDisplay;
    dryRun?: boolean;
    onChange?: (changes: DesignerChange[]) => void;
    saveActions?: SaveAction[];
}

export default function DisplayDesigner({
    hid: hidProp, display: displayProp, dryRun, onChange, saveActions,
}: DisplayDesignerProps) {
    const ctxId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;
    const hid = hidProp ?? ctxId;
    if (!hid) return <LoadingConfiguration />;
    return (
        <DesignerSave dryRun={dryRun} onChange={onChange}>
            <HistoryProvider>
                <SelectionProvider>
                    <DisplayPreviewProvider>
                        <DisplayDesignerLoader hid={hid} displayProp={displayProp} saveActions={saveActions} />
                    </DisplayPreviewProvider>
                </SelectionProvider>
            </HistoryProvider>
        </DesignerSave>
    );
}

function DisplayDesignerLoader({
    hid, displayProp, saveActions,
}: {
    hid: string;
    displayProp?: IDisplay;
    saveActions?: SaveAction[];
}) {
    const displayQuery = useConfiguration<IDisplay>(displayProp ? undefined : `/displays/${hid}`);
    const display = displayProp ?? displayQuery.data;
    if (!display || !display.entity) return <LoadingConfiguration />;
    return <DisplayDesignerInner display={display} saveActions={saveActions} />;
}
