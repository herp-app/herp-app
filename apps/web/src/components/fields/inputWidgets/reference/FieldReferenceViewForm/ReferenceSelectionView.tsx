import type { ISelectionOptions, IValues, IView } from "herp-types";
import { useMemo } from "react";
import { DialogContent, Grid, Skeleton } from "@mui/material";
import { ViewProvider } from "../../../../views/ViewContext";
import View from "../../../../views/View";
import ContextWaitHint from "../../../../views/ContextWaitHint";
import useConfiguration from "../../../../../utils/useConfiguration";
import useBundleDirectory from "../../../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../../../utils/bundleDirectory";

/**
 * @file Select tab of the reference modal: the configured view in selection mode, scoped by the
 * resolved reference filter — or, while that filter cannot resolve, the reason instead of the list.
 * The view loads under the bundle name (`contentPathOf`) and waits until it is known.
 */

type Props = {
    viewId: string;
    /** Selection is applied from the modal's top-right Apply button, not here —
     *  this only reports the currently selected rows up to the modal. */
    onSelectionChange: (ids: string[]) => void;
    /** Double-click on an entry: select it and apply right away. */
    onSelectionApply?: (ids: string[]) => void;
    /** Pre-selected hids (the field's current value). */
    selected?: string[];
    /** Selection constraints handed to the view; default single (`max: 1`).
     *  A multiple-reference field passes its own min/max. */
    selection?: ISelectionOptions;
    /** Pre-resolved reference filter — appended to the view's query. */
    referenceFilter?: IValues;
    /** The filter's unresolved-pill error — blocks the list instead of showing it unfiltered. */
    referenceFilterError?: string;
    /** Context values the filter still lacks (`key:path`) — they block the list, too. */
    referenceFilterWaitsFor?: string[];
}

export default function ReferenceSelectionView (props: Props) {
    const { viewId, onSelectionChange, onSelectionApply, selected, selection, referenceFilter, referenceFilterError, referenceFilterWaitsFor} = props;
    const {data: configuration} = useConfiguration<IView>('/views/' + viewId)
    const { nameOf } = useBundleDirectory();
    // Empty until the bundle name is known. The view mounts only then, so it loads once.
    const requestPath = useMemo(() => contentPathOf(configuration?.entity, nameOf), [configuration?.entity, nameOf]);
    // ViewProvider takes the base filter JSON-serialized; the values arrive
    // already resolved (see FieldReferenceViewForm), so nothing is dropped as
    // an unresolved expression on the way.
    const baseFilter = useMemo(() => referenceFilter ? JSON.stringify(referenceFilter) : undefined, [referenceFilter]);

    // A reference filter that cannot resolve yet (e.g. the sibling field it
    // depends on is still empty) must BLOCK the list — an unfiltered list
    // would offer exactly the entries the filter exists to exclude.
    if (referenceFilterError || (referenceFilterWaitsFor && referenceFilterWaitsFor.length > 0)) {
        return <DialogContent dividers={true}>
            <ContextWaitHint error={referenceFilterError} waitingFor={referenceFilterWaitsFor} />
        </DialogContent>;
    }

    return <>

        {/* LOADING FORM SCREEN */}
        {(!configuration || !requestPath) && <Grid container spacing={3}>
            {Array.from(Array(42).keys()).map(item => <Grid key={item} item xs={4}>
                <Skeleton variant="rectangular" width="100%" height={30} />
            </Grid>
            )}
        </Grid>}

        {/* DISPLAY FORM */}
        {configuration && requestPath && <DialogContent dividers={true}>
            <ViewProvider
                configuration={configuration}
                selection={selection ?? { max: 1 }}
                selected={selected ?? []}
                onSelectionApply={onSelectionApply}
                requestPath={requestPath}
                baseFilter={baseFilter}
            >
                <View
                    view={configuration}
                    disableActions={true}
                    onSelect={onSelectionChange}
                 />
            </ViewProvider>
        </DialogContent>}

    </>
}
