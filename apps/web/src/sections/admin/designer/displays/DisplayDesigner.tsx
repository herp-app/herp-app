import type { IDisplay } from 'herp-types';
import { useEffect, useMemo } from 'react';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import useConfiguration from '../../../../utils/useConfiguration';
import { useDataContextById } from '../../../../app/dataContext/DataContext';
import { DesignerSave } from '../_shared/save/DesignerSave';
import DesignerDebugPanel from '../_shared/save/DesignerDebugPanel';
import type { SaveAction } from '../_shared/save/DesignerSaveModal';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { SelectionProvider } from '../_shared/SelectionContext';
import type { DesignerChange } from '../_shared/save/references';
import { FieldResolverProvider, useFieldResolver } from '../_shared/field/FieldResolver';
import { normalizeForResolver } from '../_shared/field/normalizeForResolver';
import { DisplayDesignerInner } from './DisplayDesignerInner';
import { DisplayPreviewProvider } from './DisplayPreviewContext';
import useMenuQuickCreateAction from '../menus/useMenuQuickCreateAction';

/**
 * @file The DisplayDesigner. It mirrors `FormDesigner`'s composition
 * (DesignerSave + HistoryProvider + SelectionProvider + FieldResolverProvider)
 * but renders a display editor.
 *
 * Displays don't create fields — the palette only offers existing entity
 * fields. Field-level changes (e.g. `defaultDisplayWidget`) are made via
 * `FieldEdit`, available by selecting the field's placement.
 *
 * The loader walks the loaded display payload at the DataLoader boundary.
 * Every embedded sub-field/widget registers into the resolver as the
 * baseline, and the store keeps them flat with hid strings as references.
 * The display tree itself is passed on unchanged.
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
        // Store outermost so DesignerSave can forward field/widget writes
        // into it (see DesignerSave.pushChange / .save()).
        <FieldResolverProvider>
            <DesignerSave dryRun={dryRun} onChange={onChange}>
                <HistoryProvider>
                    <SelectionProvider>
                        <DisplayPreviewProvider>
                            <DisplayDesignerLoader hid={hid} displayProp={displayProp} saveActions={saveActions} />
                        </DisplayPreviewProvider>
                    </SelectionProvider>
                </HistoryProvider>
                {import.meta.env.DEV && <DesignerDebugPanel />}
            </DesignerSave>
        </FieldResolverProvider>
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
    const rawDisplay = displayProp ?? displayQuery.data;
    const resolver = useFieldResolver();

    const normalized = useMemo(() => {
        if (!rawDisplay || !rawDisplay.entity) return undefined;
        return normalizeForResolver(rawDisplay);
    }, [rawDisplay]);

    useEffect(() => {
        if (!normalized || !resolver) return;
        // Install the loaded fields/widgets as the BASELINE. The diff
        // (current vs baseline) drives the save plan.
        resolver.setBaseline(normalized.fields, normalized.widgets);
    }, [normalized, resolver]);

    // Always offer "Create menu entry" after a successful save. Displays
    // route via the `display` action arm (menu's `action.display = <hid>`).
    const { saveAction: menuQuickCreateAction, modal: menuQuickCreateModal } = useMenuQuickCreateAction({
        linkHid: normalized ? String(normalized.value._hid) : '',
        actionKind: 'display',
        bundle: String(normalized?.value.bundle ?? ''),
        suggestedLabel: normalized?.value.label,
    });
    const mergedActions = [
        ...(saveActions ?? []),
        menuQuickCreateAction,
    ];

    if (!normalized) return <LoadingConfiguration />;
    return <>
        <DisplayDesignerInner display={normalized.value} saveActions={mergedActions} />
        {menuQuickCreateModal}
    </>;
}
