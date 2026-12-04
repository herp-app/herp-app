import type { IElementViewVariant, IView } from 'herp-types';
import { Box, Grid, Skeleton } from '@mui/material';
import { useEffect, useMemo, useRef } from 'react';
import { useAtomValue } from 'jotai';
import { ViewProvider, viewDataAtom, viewDataFetchingAtom, viewQueryAtom } from '../views/ViewContext';
import { viewTypeBehaviorOf } from '../views/viewTypeBehaviors';
import { useLayoutEmptyContent } from './LayoutEmptyContent';
import View from '../views/View';
import useConfiguration from '../../utils/useConfiguration';
import { getHid, isHidOrTempId } from '../../utils/helper';
import useBundleDirectory from '../../utils/useBundleDirectory';
import { contentPathOf } from '../../utils/bundleDirectory';
import HtmlComment from '../../utils/HtmlComment';
import { EmbeddedViewActionsScope } from '../../ui/section/CardActions';

/**
 * @file Layout element that embeds a view (table, kanban, …) in a dashboard,
 * display or form layout. The view loads its records under the bundle name
 * (`contentPathOf`), so it hears the content events of its entity. It shows
 * the skeleton until the bundle name is known. Once loaded without any entry (and without a filter or
 * search of the viewer's own) it reports itself empty to its layout, which hides it where the layout
 * hides its empty fields (`LayoutEmptyContent`). A view type that loads its records itself (planner,
 * calendar) keeps them out of the view data, so it never reports itself empty.
 */

/** Whether a query value (filter, search) is set to something. */
function isSet(value: unknown): boolean {
    if (value === undefined || value === null || value === '') return false;
    if (typeof value === 'object') return Object.keys(value as object).length > 0;
    return true;
}

/** How long a view must stay without entries before it counts as empty (ms). */
const EMPTY_SETTLE_MS = 300;

/** Reports to the layout whether the view has loaded without entries; renders nothing. Mounted
 *  inside the view's provider, so it reads this placement's own data. A view type with `ownLoading`
 *  has no records in that data, so it is never empty here. */
function ViewEmptyReporter({ placementFiltered, ownLoading }: { placementFiltered: boolean; ownLoading: boolean }): null {
    const emptyContent = useLayoutEmptyContent();
    const data = useAtomValue(viewDataAtom);
    const fetching = useAtomValue(viewDataFetchingAtom);
    const query = useAtomValue(viewQueryAtom) as Record<string, unknown>;
    // A list narrowed by the viewer is not empty, it just matches nothing right now.
    const narrowed = !placementFiltered && (isSet(query.filter) || isSet(query.search));
    const empty = !ownLoading && !fetching && !narrowed && !!data && data.length === 0 && data.data.length === 0;
    const setEmpty = emptyContent?.setEmpty;
    useEffect(() => {
        if (!setEmpty) return undefined;
        if (!empty) {
            setEmpty(false);
            return undefined;
        }
        // "Empty" has to last a moment: right after mounting the view has no rows yet and has not
        // started loading, and the card must not close and reopen for that.
        const timer = window.setTimeout(() => setEmpty(true), EMPTY_SETTLE_MS);
        return () => window.clearTimeout(timer);
    }, [empty, setEmpty]);
    return null;
}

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
            {/* Keep this embedded view's action buttons local: in the header of the card around it,
                else in a row above the view. Without the scope `SectionHeaderActions` portals up to
                the host Dashboard/Display's own `SectionHeader` and mixes the actions of several
                embedded views. */}
            <EmbeddedViewActionsScope>
                <ViewProvider configuration={showDoc} requestPath={requestPath} query={initialQuery} baseFilter={variant.defaultFilter}>
                    <ViewEmptyReporter placementFiltered={!!variant.filterOverride} ownLoading={!!viewTypeBehaviorOf(showDoc).ownLoading} />
                    <View view={showDoc} disableActions={false} />
                </ViewProvider>
            </EmbeddedViewActionsScope>
        </Box>
    );
}
