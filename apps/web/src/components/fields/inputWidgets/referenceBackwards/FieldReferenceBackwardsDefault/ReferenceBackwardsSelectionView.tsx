import {useState } from "react";
import { Button, DialogActions, DialogContent, Grid, Skeleton } from "@mui/material";
import { IView } from "../../../../views/IView";
import { ViewProvider } from "../../../../views/ViewContext";
import View from "../../../../views/View";
import T from "../../../../translation/Translation";
import useConfiguration from "../../../../../utils/useConfiguration";
import { IEntity } from "../../../../forms/IForm";
import { IFieldReferenceBackwards } from "../../../types/IFieldReferenceBackwards";
import { getTableViewConfigFromSchema } from "../../../../views/ViewUtils";
import { getLabelKey } from "../../../../../utils/helper";
import { IValues } from "../../../../../app/IApp";

type Props = {
    viewId?: string;
    handleClose: () => void;
    onChange: (value: string) => void;
    value?: string;
    referenceBackwardsField: IFieldReferenceBackwards;
}

export default function ReferenceBackwardsSelectionView (props: Props) {
    const { viewId , handleClose, onChange, value, referenceBackwardsField} = props;
    const [selected, setSelected] = useState<string>();
    const {data: view} = useConfiguration<IView>(viewId ? '/views/' + viewId : undefined);
    const [, entityBundle, entityName] = referenceBackwardsField.reference.type.split("__");
    const {data: entity} = useConfiguration<IEntity>(!viewId ? `/entities/${entityBundle}/${entityName}` : undefined);

    const defaultColumn = entity ? getLabelKey(entity.fields as IValues, undefined, true) : "";
    const configuration = view ? view : // Use view when set
                                        entity ? getTableViewConfigFromSchema(entityName, entity.fields, { // Generate view data when not set as default
                                            columnsByName: [defaultColumn ? defaultColumn : ""],
                                            bundle: entityBundle,
                                        })
                                        : undefined;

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