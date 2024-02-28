import { useEffect, useRef, useState } from "react";
import { IEntity, IFormResponse } from "../../forms/IForm";
import { useNotificationDispatch } from "../../notifications/NotificationContext";
import axios from "axios";
import Config from "../../../Config";
import { Box, Grid, Skeleton } from "@mui/material";
import Form from "../../forms/Form";
import { FieldPath } from "../../menus/IMenu";
import { FormActionRef } from "../../forms/FormAction";
import { useViewState } from "../ViewContext";
import ViewKanbanSidebarActions from "./ViewKanbanSidebarActions";
import AutoSaveStatus from "../../../ui/components/AutoSaveStatus";
import useContentById from "../../../utils/useContentById";
import { getBundleName } from "../../../utils/helper";

type Props = {
    form: IFormResponse;
    entity: IEntity;
    handleClose?: () => void;
    contentId: string;
}

export default function ViewKanbanSidebar (props: Props) {
    const { form: configuration , contentId, entity} = props;
    const notify = useNotificationDispatch();
    const actionRef = useRef<FormActionRef>(null);
    const [saveStatus, setSaveStatus] = useState<"unsaved" | "saving" | "saved">("saved");
    const changeTimeout = useRef<NodeJS.Timeout>();
    const { configuration: viewConfiguration } = useViewState();
    const {data: loadedValues} = useContentById(contentId);

    // Clear timeout when unmounting
    useEffect(() => () => {
        if (changeTimeout.current) clearTimeout(changeTimeout.current);
    }, []);

    return <>

        {/* LOADING FORM SCREEN */}
        {!loadedValues && <Grid container spacing={3}>
            {Array.from(Array(10).keys()).map(item => <Grid key={item} item xs={12}>
                <Skeleton variant="rectangular" width="100%" height={50} />
            </Grid>
            )}
        </Grid>}


        {/* DISPLAY FORM */}
        {loadedValues && <>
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

                                notify({type: "NEW", notification: {
                                    severity: "error",
                                    title: `Could not save ${entity.label}`,
                                    message: e.message,
                                }})

                                throw e;
                            }

                        }}
                    />
            </>}

    </>
}