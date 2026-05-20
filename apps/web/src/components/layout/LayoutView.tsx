import type { IElementViewVariant, IView } from 'herp-types';
import { Box, Grid, Skeleton } from '@mui/material';
import { ViewProvider } from '../views/ViewContext';
import View from '../views/View';
import useConfiguration from '../../utils/useConfiguration';
import HtmlComment from '../../utils/HtmlComment';
import { getHid } from '../../utils/helper';

/**
 * Renderer for `slot.element = { view: { viewReference, filterOverride? } }`.
 * Loads the referenced `IView` document, mounts it under a `ViewProvider` so
 * its actions / selection state stay scoped to this placement, and renders
 * the configured viewType (table / kanban / …) via the shared `<View>`
 * dispatcher.
 *
 * `filterOverride` (when set) lands on the ViewProvider's initial `query`
 * — the same channel the URL / settings layers feed query filters through.
 * Phase 1 treats this as a starting query; Phase 2 will likely decide on
 * merge-with-saved-filter semantics once a settings UI is in place.
 */
export default function LayoutView({ view: variant }: { view: IElementViewVariant }) {
    const viewHid = typeof variant.viewReference === 'string'
        ? variant.viewReference
        : variant.viewReference
            ? getHid(variant.viewReference)
            : '';
    const { data: viewDoc } = useConfiguration<IView>(
        viewHid ? `/views/${viewHid}` : undefined,
    );

    if (!viewHid) return null;

    if (!viewDoc) {
        return (
            <Grid container spacing={1}>
                {Array.from(Array(6).keys()).map((i) => (
                    <Grid item xs={4} key={i}>
                        <Skeleton variant="rectangular" height={28} />
                    </Grid>
                ))}
            </Grid>
        );
    }

    const requestPath = `content/${viewDoc.entity.bundle}/${viewDoc.entity.name}`;
    // Hand the override through as initial query. Cast through `unknown` —
    // `filterOverride` is declared as `IValues` in herp-types so the renderer
    // doesn't lock callers into a specific filter dialect.
    const initialQuery = variant.filterOverride
        ? (variant.filterOverride as unknown as Parameters<typeof ViewProvider>[0]['query'])
        : undefined;

    return (
        <Box sx={{ width: '100%' }}>
            <HtmlComment text="Layout Element: view" />
            <ViewProvider configuration={viewDoc} requestPath={requestPath} query={initialQuery}>
                <View view={viewDoc} disableActions={false} />
            </ViewProvider>
        </Box>
    );
}
