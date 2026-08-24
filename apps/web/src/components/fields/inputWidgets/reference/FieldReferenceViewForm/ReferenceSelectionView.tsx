import type { IValues, IView } from "herp-types";
import { useMemo, useState } from "react";
import { Alert, Button, DialogActions, DialogContent, Grid, Skeleton } from "@mui/material";
import { ViewProvider } from "../../../../views/ViewContext";
import View from "../../../../views/View";
import T from "../../../../translation/Translation";
import useConfiguration from "../../../../../utils/useConfiguration";

type Props = {
    viewId: string;
    handleClose: () => void;
    onChange: (value: string) => void;
    value?: string;
    /** Pre-resolved reference filter — appended to the view's query. */
    referenceFilter?: IValues;
    /** The filter's unresolved-pill error — blocks the list instead of showing it unfiltered. */
    referenceFilterError?: string;
}

export default function ReferenceSelectionView (props: Props) {
    const { viewId , handleClose, onChange, value, referenceFilter, referenceFilterError} = props;
    const [selected, setSelected] = useState<string>();
    const {data: configuration} = useConfiguration<IView>('/views/' + viewId)
    // ViewProvider takes the base filter JSON-serialized; the values arrive
    // already resolved (see FieldReferenceViewForm), so nothing is dropped as
    // an unresolved expression on the way.
    const baseFilter = useMemo(() => referenceFilter ? JSON.stringify(referenceFilter) : undefined, [referenceFilter]);

    // A reference filter that cannot resolve yet (e.g. the sibling field it
    // depends on is still empty) must BLOCK the list — an unfiltered list
    // would offer exactly the entries the filter exists to exclude.
    if (referenceFilterError) {
        return <>
            <DialogContent dividers={true}>
                <Alert severity="info"><T>{referenceFilterError}</T></Alert>
            </DialogContent>
            <DialogActions>
                <Button onClick={handleClose}><T>Cancel</T></Button>
            </DialogActions>
        </>;
    }

    return <>

        {/* LOADING FORM SCREEN */}
        {(!configuration) && <Grid container spacing={3}>
            {Array.from(Array(42).keys()).map(item => <Grid key={item} item xs={4}>
                <Skeleton variant="rectangular" width="100%" height={30} />
            </Grid>
            )}
        </Grid>}

        {/* DISPLAY FORM */}
        {configuration && <>
            <DialogContent dividers={true}>
                <ViewProvider
                    configuration={{
                        ...configuration,
                        selection: {
                            maxSelect: 1,
                        }
                    }}
                    selected={value ? [value]: []}
                    requestPath={`content/${configuration.entity.bundle}/${configuration.entity.name}`}
                    baseFilter={baseFilter}
                >
                    <View
                        view={configuration}
                        disableActions={true}
                        onSelect={(id) => {
                            setSelected(id && id.length === 1 ? id[0] : undefined);
                        }}
                     />
                </ViewProvider>
            </DialogContent>
            <DialogActions>
                <Button onClick={handleClose}><T>Cancel</T></Button>
                <Button
                    disabled={selected ? false : true}
                    onClick={() => {
                        if (selected) {
                            onChange(selected);
                        }
                    }}
                ><T>Apply</T></Button>
            </DialogActions>
            </>}

    </>
}