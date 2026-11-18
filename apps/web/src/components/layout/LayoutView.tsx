import type { IElementViewVariant, IView } from 'herp-types';
import { Box, Grid, Skeleton } from '@mui/material';
import { useMemo, useRef } from 'react';
import { ViewProvider } from '../views/ViewContext';
import View from '../views/View';
import useConfiguration from '../../utils/useConfiguration';
import { getHid, isHidOrTempId } from '../../utils/helper';
import useBundleDirectory from '../../utils/useBundleDirectory';
import { contentPathOf } from '../../utils/bundleDirectory';
import HtmlComment from '../../utils/HtmlComment';
import { ScopedSectionActions } from '../../ui/section/ScopedSectionActions';

/**
 * @file Layout element that embeds a view (table, kanban, …) in a dashboard,
 * display or form layout. The view loads its records under the bundle name
 * (`contentPathOf`), so it hears the content events of its entity. It shows
 * the skeleton until the bundle name is known.
 */

/**
 * Renderer for `slot.element = { view: { viewReference, filterOverride? } }`.
 * Loads the referenced `IView` document, mounts it under a `ViewProvider` so
 * its actions / selection state stay scoped to this placement, and renders
 * the configured viewType (table / kanban / …) via the shared `<View>`
 * dispatcher.
 *
 * `filterOverride` (when set) lands on the ViewProvider's initial `query`
 * — the same channel the URL / settings layers feed query filters through.
 *
 * **Stability invariants** (canvas-editing experience):
 *   - Only fetch against full hids or temp ids (`isHidOrTempId`). Half-typed
 *     `viewReference` values produce 500s and worse — toggle `viewDoc`
 *     between defined / undefined, cycling the View subtree's mount state.
 *   - Hold a `lastGoodRef` so the View stays mounted across re-fetches
 *     instead of unmounting on every keystroke.
 */
export default function LayoutView({ view: variant }: { view: IElementViewVariant }) {
    const viewHid = typeof variant.viewReference === 'string'
        ? variant.viewReference
        : variant.viewReference
            ? getHid(variant.viewReference)
            : '';
    const { data: viewDoc } = useConfiguration<IView>(
        isHidOrTempId(viewHid) ? `/views/${viewHid}` : undefined,
    );

    const lastGoodRef = useRef<IView | null>(null);
    if (viewDoc) lastGoodRef.current = viewDoc;
    if (!viewHid) lastGoodRef.current = null;

    const showDoc = viewDoc ?? lastGoodRef.current ?? undefined;
    const { nameOf } = useBundleDirectory();
    // Empty until the bundle name is known. The view mounts only then, so it loads once.
    const requestPath = useMemo(() => contentPathOf(showDoc?.entity, nameOf), [showDoc?.entity, nameOf]);

    if (!viewHid) return null;

    const marker = <HtmlComment text={`ELEMENT: LayoutView: ${viewHid}`} />;

    if (!showDoc || !requestPath) {
        return (
            <Grid container spacing={1}>
                {marker}
                {Array.from(Array(6).keys()).map((i) => (
                    <Grid item xs={4} key={i}>
                        <Skeleton variant="rectangular" height={28} />
                    </Grid>
                ))}
            </Grid>
        );
    }

    const initialQuery = variant.filterOverride
        ? (variant.filterOverride as unknown as Parameters<typeof ViewProvider>[0]['query'])
        : undefined;

    return (
        <Box sx={{ width: '100%' }}>
            {marker}
            {/* Keep this embedded view's action buttons local. Without the
                scope override, `SectionHeaderActions` portals up to the
                host Dashboard/Display's own `SectionHeader` and mixes the
                actions of several embedded views. The local anchor sits
                above the view's own element container. */}
            <ScopedSectionActions>
                <ViewProvider configuration={showDoc} requestPath={requestPath} query={initialQuery} baseFilter={variant.defaultFilter}>
                    <View view={showDoc} disableActions={false} />
                </ViewProvider>
            </ScopedSectionActions>
        </Box>
    );
}
