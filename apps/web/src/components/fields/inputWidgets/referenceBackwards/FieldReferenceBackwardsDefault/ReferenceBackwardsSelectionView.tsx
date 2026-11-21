import type { IEntity, IFieldReferenceBackwards, IValues, IView } from "herp-types";
import { parseContentType } from "herp-types";
import { useMemo } from "react";
import { DialogContent, Grid, Skeleton } from "@mui/material";
import { ViewProvider } from "../../../../views/ViewContext";
import View from "../../../../views/View";
import useConfiguration from "../../../../../utils/useConfiguration";
import { QUIET_FORBIDDEN } from "../../../../../utils/quietStatuses";
import { getTableViewConfigFromSchema } from "../../../../views/ViewUtils";
import { getLabelKey } from "../../../../../utils/helper";
import useBundleDirectory from "../../../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../../../utils/bundleDirectory";

/**
 * @file Selection view of a backwards-reference field: the configured view, or a table generated from
 * the referencing entity's schema. The list loads under the bundle name (`contentPathOf`). A
 * configured view waits until the name is known, a generated one carries it already.
 */

type Props = {
    viewId?: string;
    /** Selection is applied from the modal's top-right Apply button, not here —
     *  this only reports the currently selected row up to the modal. */
    onSelectionChange: (id: string | undefined) => void;
    /** Double-click on an entry: select it and apply right away. */
    onSelectionApply?: (id: string) => void;
    value?: string;
    referenceBackwardsField: IFieldReferenceBackwards;
}

export default function ReferenceBackwardsSelectionView (props: Props) {
    const { viewId, onSelectionChange, onSelectionApply, value, referenceBackwardsField} = props;
    const {data: view} = useConfiguration<IView>(viewId ? '/views/' + viewId : undefined);
    const referenceRef = parseContentType(referenceBackwardsField.reference.type);
    const {data: entity, error: entityError} = useConfiguration<IEntity>(!viewId ? `/entities/${referenceRef?.bundle}/${referenceRef?.entity}` : undefined, QUIET_FORBIDDEN);

    const defaultColumn = entity ? getLabelKey(entity.fields as IValues, undefined, true) : "";
    const configuration = view ? view : // Use view when set
                                        entity && referenceRef ? getTableViewConfigFromSchema(referenceRef.entity, entity.fields, { // Generate view data when not set as default
                                            columnsByName: [defaultColumn ? defaultColumn : ""],
                                            bundle: referenceRef.bundle,
                                        })
                                        : undefined;
    const { nameOf } = useBundleDirectory();
    // Empty until the bundle name is known. The view mounts only then, so it loads once.
    const requestPath = useMemo(() => contentPathOf(configuration?.entity, nameOf), [configuration?.entity, nameOf]);

    return <>

        {/* LOADING FORM SCREEN (not when the entity cannot be read: nothing to wait for) */}
        {((!configuration || !requestPath) && !entityError) && <Grid container spacing={3}>
            {Array.from(Array(42).keys()).map(item => <Grid key={item} item xs={4}>
                <Skeleton variant="rectangular" width="100%" height={30} />
            </Grid>
            )}
        </Grid>}

        {/* DISPLAY FORM */}
        {configuration && requestPath && <>
            <DialogContent dividers={true}>
                <ViewProvider
                    configuration={configuration}
                    selection={{ max: 1 }}
                    selected={value ? [value]: []}
                    onSelectionApply={onSelectionApply ? (ids) => { if (ids.length === 1) onSelectionApply(ids[0]); } : undefined}
                    requestPath={requestPath}
                >
                    <View
                        view={configuration}
                        disableActions={true}
                        onSelect={(id) => {
                            onSelectionChange(id && id.length === 1 ? id[0] : undefined);
                        }}
                     />
                </ViewProvider>
            </DialogContent>
            </>}

    </>
}