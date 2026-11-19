import type { FormActionRef } from "../../forms/FormAction";
import { Alert } from "herp-ui";
import type { FieldPath, IEntity, IForm, IValues } from "herp-types";
import { useEffect, useMemo, useRef, useState } from "react";

import axios from "axios";
import Config from "../../../Config";
import { Box, Grid, Skeleton } from "@mui/material";
import Form from "../../forms/Form";
import { useAtomValue } from "jotai";
import { viewConfigAtom } from "../ViewContext";
import ViewKanbanSidebarActions from "./ViewKanbanSidebarActions";
import AutoSaveStatus from "../../../ui/components/AutoSaveStatus";
import useContentById, { isNotFoundError } from "../../../utils/useContentById";
import T from "../../translation/Translation";
import useBundleDirectory from "../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../utils/bundleDirectory";
import { DataContextProvider } from "../../../app/dataContext/DataContext";

/**
 * @file The sidebar of a kanban card: the record in the view's form, saved a moment after each
 * change. It saves under the bundle name of the entity (`contentPathOf`), so the form shows once
 * that name is known.
 */

/** The answer of the api to a value the schema refuses. */
type ValidationErrorAnswer = { name: string; type: string; path: FieldPath; message: string; schemaName: string; errorText: string };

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
    const { nameOf } = useBundleDirectory();
    // Empty until the bundle name is known. The form shows only then.
    const contentPath = useMemo(() => contentPathOf(configuration.entity, nameOf), [configuration.entity, nameOf]);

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
        {(!loadedValues || !contentPath) && !loadError && <Grid container spacing={3}>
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
        {loadedValues && contentPath && <DataContextProvider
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
                        appliesOnChange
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
                            const valuesToSend: Partial<IValues> = {
                                ...values,
                            };
                            delete valuesToSend._hid;

                            try {
                                // update content
                                setSaveStatus("saving");
                                const result = await axios.put(`${Config.backend_uri}/${contentPath}/${contentId}`, valuesToSend);
                                if (result.data._hid) {
                                    setSaveStatus("saved");
                                }
                                
                            } catch (e) {
                                const answer = (e as { response?: { data?: Partial<ValidationErrorAnswer> } }).response?.data;
                                if (answer?.name === "ValidationError") {
                                    const validationError = answer as ValidationErrorAnswer;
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