import type { FormActionRef } from "../../forms/FormAction";
import type { FieldPath, IEntity, IForm } from "herp-types";
import { useEffect, useRef, useState } from "react";

import axios from "axios";
import Config from "../../../Config";
import { Alert, Box, Grid, Skeleton } from "@mui/material";
import Form from "../../forms/Form";
import { useAtomValue } from "jotai";
import { viewConfigAtom } from "../ViewContext";
import ViewKanbanSidebarActions from "./ViewKanbanSidebarActions";
import AutoSaveStatus from "../../../ui/components/AutoSaveStatus";
import useContentById, { isNotFoundError } from "../../../utils/useContentById";
import T from "../../translation/Translation";
import { getBundleName } from "../../../utils/helper";
import { DataContextProvider } from "../../../app/dataContext/DataContext";

type Props = {
    form: IForm;
    entity: IEntity;
    handleClose?: () => void;
    contentId: string;
}

export default function ViewKanbanSidebar (props: Props) {
    const { form: configuration , contentId, entity} = props;
    const actionRef = useRef<FormActionRef>(null);
    const [saveStatus, setSaveStatus] = useState<"unsaved" | "saving" | "saved">("saved");
    const changeTimeout = useRef<ReturnType<typeof setTimeout>>();
    const viewConfiguration = useAtomValue(viewConfigAtom);
    const {data: loadedValues, error: loadError} = useContentById(contentId);

    // Clear timeout when unmounting
    useEffect(() => () => {
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
    }, []);

    return <>

        {/* RECORD MISSING / NOT LOADABLE */}
        {loadError && <Alert severity="warning" variant="outlined">
            <T>{isNotFoundError(loadError) ? "The record no longer exists." : "The record could not be loaded."}</T>
        </Alert>}

        {/* LOADING FORM SCREEN */}
        {!loadedValues && !loadError && <Grid container spacing={3}>
            {Array.from(Array(10).keys()).map(item => <Grid key={item} item xs={12}>
                <Skeleton variant="rectangular" width="100%" height={50} />
            </Grid>
            )}
        </Grid>}


        {/* DISPLAY FORM */}
        {/* The sidebar is mounted tab-independently by the view, so it carries no
            contentId from the tab. Publish the selected row's contentId into its
            own context layer so context-aware layout elements (e.g. a Timeline)
            resolve the selected record — the form fields read values by prop. */}
        {loadedValues && <DataContextProvider
                contextName="view-sidebar"
                initialData={{ contentId: { values: { _hid: "", contentId }, schema: {} } }}
            ><>
                    <Box
                        sx={{
                            display: "flex",
                            justifyContent: "flex-end",
                        }}
                    >
                        <Box flexGrow={1}>
                            <AutoSaveStatus
                                status={saveStatus === "unsaved" ? "changed" : saveStatus === "saved" ? "unchanged" : "saving"}
                            />
                        </Box>
                        <ViewKanbanSidebarActions
                            actions={viewConfiguration.viewType.kanban ? viewConfiguration.viewType.kanban.itemActions : []} 
                            item={loadedValues} 
                        />
                    </Box>
                    <Form
                        hid={configuration._hid}
                        name={configuration.name}
                        schema={entity.fields}
                        layouts={configuration.layouts}
                        actionRef={actionRef}
                        values={loadedValues}
                        onChange={(values) => {
                            setSaveStatus("unsaved");
                            if (changeTimeout.current) clearTimeout(changeTimeout.current);
                            changeTimeout.current = setTimeout(() => {
                                if (actionRef.current)  actionRef.current.saved()
                            }, 1200);
                        }}
                        onSubmit={async (values, dispatch) => {
                            let valuesToSend: any = {
                                ...values,
                            }
                            delete valuesToSend._hid;

                            try {
                                // update content
                                setSaveStatus("saving");
                                const result = await axios.put(`${Config.backend_uri}/content/${getBundleName(configuration.entity.bundle)}/${configuration.entity.name}/${contentId}`, valuesToSend);
                                if (result.data._hid) {
                                    setSaveStatus("saved");
                                }
                                
                            } catch (e: any) {
                                if (e.response.data.name === "ValidationError") {
                                    const validationError: {name: string, type: string, path: FieldPath, message: string, schemaName: string, errorText: string} = e.response.data;
                                    dispatch({
                                        type: "SHOW_ERROR", 
                                        fieldPath: validationError.path,
                                    });
                                    dispatch({
                                        type: "SET_ERROR", 
                                        fieldPath: validationError.path,
                                        error: validationError.errorText,
                                    });
                                    throw e;
                                }

                                throw e;
                            }

                        }}
                    />
            </></DataContextProvider>}

    </>
}