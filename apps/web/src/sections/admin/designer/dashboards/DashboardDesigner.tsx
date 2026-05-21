import type { IDashboard } from 'herp-types';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import useConfiguration from '../../../../utils/useConfiguration';
import { useDataContextById } from '../../../../app/dataContext/DataContext';
import { DesignerSave } from '../_shared/save/DesignerSave';
import DesignerDebugPanel from '../_shared/save/DesignerDebugPanel';
import type { SaveAction } from '../_shared/save/DesignerSaveModal';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { SelectionProvider } from '../_shared/SelectionContext';
import type { DesignerChange } from '../_shared/save/references';
import { FieldResolverProvider } from '../_shared/field/FieldResolver';
import { DashboardDesignerInner } from './DashboardDesignerInner';
import { DashboardPreviewProvider } from './DashboardPreviewContext';

/**
 * Composition wrapper for the DashboardDesigner. Mirrors `DisplayDesigner`
 * minus the entity-fields baseline (dashboards aren't entity-bound, so the
 * resolver has nothing to install).
 *
 * The dashboard hid comes from the prop or — when navigated to via menu —
 * from the route's `contentId` data context key.
 */

export interface DashboardDesignerProps {
    hid?: string;
    dashboard?: IDashboard;
    dryRun?: boolean;
    onChange?: (changes: DesignerChange[]) => void;
    saveActions?: SaveAction[];
}

export default function DashboardDesigner({
    hid: hidProp, dashboard: dashboardProp, dryRun, onChange, saveActions,
}: DashboardDesignerProps) {
    const ctxId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;
    const hid = hidProp ?? ctxId;
    if (!hid) return <LoadingConfiguration />;
    return (
        <FieldResolverProvider>
            <DesignerSave dryRun={dryRun} onChange={onChange}>
                <HistoryProvider>
                    <SelectionProvider>
                        <DashboardPreviewProvider>
                            <DashboardDesignerLoader hid={hid} dashboardProp={dashboardProp} saveActions={saveActions} />
                        </DashboardPreviewProvider>
                    </SelectionProvider>
                </HistoryProvider>
                {import.meta.env.DEV && <DesignerDebugPanel />}
            </DesignerSave>
        </FieldResolverProvider>
    );
}

function DashboardDesignerLoader({
    hid, dashboardProp, saveActions,
}: {
    hid: string;
    dashboardProp?: IDashboard;
    saveActions?: SaveAction[];
}) {
    const dashboardQuery = useConfiguration<IDashboard>(dashboardProp ? undefined : `/dashboards/${hid}`);
    const dashboard = dashboardProp ?? dashboardQuery.data;

    if (!dashboard) return <LoadingConfiguration />;
    return <DashboardDesignerInner dashboard={dashboard} saveActions={saveActions} />;
}
