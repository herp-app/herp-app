import type { IView } from 'herp-types';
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
import { ViewDesignerInner } from './ViewDesignerInner';

/**
 * Composition wrapper for the ViewDesigner. Mirrors `DashboardDesigner`
 * minus the dashboard-specific preview context. The view hid comes from
 * the prop or — when navigated to via menu — from the route's
 * `contentId` data context key.
 */
export interface ViewDesignerProps {
    hid?: string;
    view?: IView;
    dryRun?: boolean;
    onChange?: (changes: DesignerChange[]) => void;
    saveActions?: SaveAction[];
}

export default function ViewDesigner({
    hid: hidProp, view: viewProp, dryRun, onChange, saveActions,
}: ViewDesignerProps) {
    const ctxId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;
    const hid = hidProp ?? ctxId;
    if (!hid) return <LoadingConfiguration />;
    return (
        <FieldResolverProvider>
            <DesignerSave dryRun={dryRun} onChange={onChange}>
                <HistoryProvider>
                    <SelectionProvider>
                        <ViewDesignerLoader hid={hid} viewProp={viewProp} saveActions={saveActions} />
                    </SelectionProvider>
                </HistoryProvider>
                {import.meta.env.DEV && <DesignerDebugPanel />}
            </DesignerSave>
        </FieldResolverProvider>
    );
}

function ViewDesignerLoader({
    hid, viewProp, saveActions,
}: {
    hid: string;
    viewProp?: IView;
    saveActions?: SaveAction[];
}) {
    const viewQuery = useConfiguration<IView>(viewProp ? undefined : `/views/${hid}`);
    const view = viewProp ?? viewQuery.data;
    const resolver = useFieldResolver();

    // Hydrate the resolver with the entity's embedded fields/widgets so
    // the DesignerStore has them in BASELINE — without this, anything
    // that lazy-registers a field (column add, preview render) would
    // surface as a phantom `field:update` in the diff and POST the
    // embedded shape (including a non-flat `defaultInputWidget`) back
    // to the backend. Mirrors `FormDesigner` / `DisplayDesigner`.
    const normalized = useMemo(() => view ? normalizeForResolver(view) : undefined, [view]);
    useEffect(() => {
        if (!normalized || !resolver) return;
        resolver.setBaseline(normalized.fields, normalized.widgets);
    }, [normalized, resolver]);

    // The view's navigation menu is created inline from the sidebar
    // (`ViewMenuBlock`) — no post-save action wired here. Lets the user
    // define the menu before adding actions, so action menus auto-attach
    // as its children and the breadcrumb chain stays clean.

    if (!view) return <LoadingConfiguration />;
    return <ViewDesignerInner view={view} saveActions={saveActions} />;
}
