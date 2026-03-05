import type { OnPlace } from "../layouts/LayoutDesignerContext";
import type { LayoutDesignerActionRef } from "../layouts/LayoutDesignerAction";
import type { IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { IEntity, IField, IFieldTypeInformation, IForm, ILayout, IValues } from "herp-types";
import Section from "../../../../ui/section/Section";
import SectionHeader from "../../../../ui/section/SectionHeader";
import SectionContent from "../../../../ui/section/SectionContent";
import T, { t } from "../../../../components/translation/Translation";
import { useDataContextById } from "../../../../app/dataContext/DataContext";
import useConfiguration from "../../../../utils/useConfiguration";
import LayoutDesigner from "../layouts/LayoutDesigner";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, ToggleButton, ToggleButtonGroup} from "@mui/material";
import EditIcon from '@mui/icons-material/Edit';
import SidebarRight from "../../../../ui/SidebarRight";
import { useMemo, useRef, useState, } from "react";
import { FormDesignerProvider, useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext";
import FormDesignerSidebar from "./FormDesignerSidebar";
import type { FormActionRef } from "../../../../components/forms/FormAction";
import FormDesignerSidebarFormEdit from "./FormDesignerSidebarFormEdit";
import FormDesignerFieldPreview from "./FormDesignerFieldPreview";
import { FormProvider } from "../../../../components/forms/formContext/FormContext";
import { useUserState } from "../../../../components/user/UserContext";
import { getUntrackedObject } from "react-tracked";
import { deepOmit, eachValueDeep, getHid, isOfType } from "../../../../utils/helper";
import Axios from "axios";
import Config from "../../../../Config";
import { camelCase, cloneDeep } from "lodash";
import LoadingConfiguration from "../../../../ui/loadingIndicators/LoadingConfiguration";
import { getNewLayout } from "../layouts/LayoutDataGenerator";

type Props = {

}

export default function FormDesigner(props: Props) {

    const contentId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;

    if (!contentId) {
        return <LoadingConfiguration />
    }

    return <FormDesignerDataLoader {...props} contentId={contentId} />
}

function FormDesignerDataLoader(props: Props & {contentId: string}) {
    const {contentId} = props;

    const {data: form} = useConfiguration<IForm>(`/forms/${contentId}`);
    const {data: fieldTypes} = useConfiguration<Array<IFieldTypeInformation>>("/fields/types");

    if (!form || !fieldTypes) {
        return <LoadingConfiguration />
    }

    const loadedElements: IFormDesignerFieldConfiguration[] = [];
    form.layouts?.forEach(layout => {
        layout.elements.forEach(layoutElement => {
            if (isOfType<IField>(layoutElement.element, "name")) {
                loadedElements.push({
                    region: layoutElement.region,
                    id: layoutElement.element.name,
                    configuration: layoutElement.element,
                    layoutHid: layout.layout._hid.toString(),
                    parent: layout.for ? layout.for.toString() : form.entity._hid.toString(),
                });
            }
        });
    });

    return <FormDesignerProvider
        elements={loadedElements}
        fieldTypes={fieldTypes}
        formConfiguration={form}
    >
        <FormDesignerUi {...props}/>
    </FormDesignerProvider>
}

function FormDesignerUi(props: Props & {contentId: string}) {
    const {elements, formConfiguration: form, layouts, deletedFieldNames, designerMode} = useFormDesignerState();
    const defaultLayout = getUntrackedObject(form.layouts?.find(layout => layout.for === undefined));
    const generatedLayout = useRef<ILayout>(getNewLayout({
        bundle: form.bundle,
        label: `Form Layout for ${form.label}`,
        name: camelCase(`formLayout ${form.name}`),
    }));
    const layout = defaultLayout ? defaultLayout.layout : generatedLayout.current;
    const dispatch = useFormDesignerDispatch();
    const layoutRef = useRef<LayoutDesignerActionRef>(null);
    const formSettingsActionRef = useRef<FormActionRef>(null);
    const {user} = useUserState();
    const [saveDialogText, setSaveDialogText] = useState<string>();
    const [saveDialogStatus, setSaveDialogStatus] = useState<"saving" | "success" | "error" | "none">("none");
    const [saveErrors, setSaveErrors] = useState<string[]>([]);
    const [formSettingsOpen, setFormSettingsOpen] = useState(false);

    const onPlace: OnPlace = ({region, item}) => {
        const formUntracked = getUntrackedObject(form)
        const data = item as IFormDesignerFieldConfiguration;
        dispatch({
            type: "ELEMENT_SET",
            element: {
                region: region,
                id: data.id,
                configuration: data.configuration,
                isNew: data.isNew,
                layoutHid: getHid(layout),
                parent: formUntracked ? getHid(formUntracked?.entity) : "",
            }
        });

        if (data.isNew) {
            dispatch({ type: "EDIT_FIELD", id: data.id });
        }
    }

    const layoutChange: (layout: ILayout) => void = (layout) => {
        dispatch({type: "LAYOUT_SET", layout});
    };

    const submit = async () => {
        setSaveDialogStatus("saving");
        setSaveErrors([]);
        const errors: string[] = [];

        // Untrack all state at the start to avoid Immer proxy issues in async flow
        const formSnapshot = cloneDeep(getUntrackedObject(form) ?? form);
        const layoutsSnapshot = cloneDeep(getUntrackedObject(layouts) ?? layouts);
        const elementsSnapshot = cloneDeep(getUntrackedObject(elements) ?? elements);
        const deletedFieldNamesSnapshot = [...(getUntrackedObject(deletedFieldNames) ?? deletedFieldNames)];

        let newFieldsOnRootLevelForEntity: {[key: string]: string} = {};
        let newHidLookup: Array<{new: string; old: string}> = [];

        const hidLookup = (old: string): string => {
            const found = newHidLookup.find(entry => entry.old === old);
            if (found) {
                return found.new;
            }
            return old;
        }

        // create or update fields. Reverse to first save the fields that have parents because they are added afterwards.
        const fields = elementsSnapshot ? [...elementsSnapshot].reverse() : [];
        let hasFieldError = false;
        for (let field of fields) {
            const fieldToSave = eachValueDeep(field.configuration, (value) => {
                return typeof value === "string" ? hidLookup(value) : value
            });

            if (field.isNew) {
                let valuesToSend = {...fieldToSave} as Omit<IValues, "_hid">;
                delete valuesToSend._hid;
                try {
                    setSaveDialogText(t("Saving field %field%", {"%field%": fieldToSave.label}));
                    const createdField = await Axios.post<IField>(`${Config.backend_uri}/fields`, valuesToSend);

                    if (createdField.data) {
                        newHidLookup.push({old: fieldToSave._hid.toString(), new: createdField.data._hid.toString()});

                        if (field.parent === formSnapshot.entity._hid.toString()) {
                            newFieldsOnRootLevelForEntity[camelCase(createdField.data.name)] = createdField.data._hid.toString();
                        }
                    }
                } catch (e) {
                    const msg = `Error creating field "${fieldToSave.label}"`;
                    console.error(msg, e);
                    errors.push(msg);
                    hasFieldError = true;
                }
            }

            if (!field.isNew && fieldToSave._hid.toString()) {
                setSaveDialogText(t("Updating field %field%", {"%field%": fieldToSave.label}));
                try {
                    await Axios.put<IField>(`${Config.backend_uri}/fields/${fieldToSave._hid.toString()}`, fieldToSave);
                } catch (e) {
                    const msg = `Error updating field "${fieldToSave.label}"`;
                    console.error(msg, e);
                    errors.push(msg);
                }
            }
        }

        // Abort if field creation failed (entity update depends on new field HIDs)
        if (hasFieldError) {
            setSaveErrors(errors);
            setSaveDialogStatus("error");
            setSaveDialogText(t("Some fields could not be saved"));
            return;
        }

        // Update Entity (if fields were added or deleted)
        const hasNewFields = Object.keys(newFieldsOnRootLevelForEntity).length > 0;
        const hasDeletedFields = deletedFieldNamesSnapshot.length > 0;
        if (hasNewFields || hasDeletedFields) {
            setSaveDialogText(t("Updating entity fields"));
            try {
                const entity = await Axios.get<IEntity>(`${Config.backend_uri}/entities/${getHid(formSnapshot.entity)}`);
                const editEntity = {
                    ...entity.data,
                    fields: Object.fromEntries(
                        Object.entries({
                            ...entity.data.fields,
                            ...newFieldsOnRootLevelForEntity,
                        }).filter(([name]) => !deletedFieldNamesSnapshot.includes(name))
                    ),
                }

                await Axios.put<IEntity>(`${Config.backend_uri}/entities/${getHid(formSnapshot.entity)}`, editEntity);
            } catch (e) {
                const msg = "Error updating the entity";
                console.error(msg, e);
                errors.push(msg);
            }
        }

        // Save layouts
        try {
            for (const layout of layoutsSnapshot) {
                if (layout.bundle !== "system") {
                    setSaveDialogText(t("Saving layouts"));

                    const layoutToSave = eachValueDeep(layout, (value) => {
                        return typeof value === "string" ? hidLookup(value) : value
                    });

                    const isNew = !layout._hid || layout._hid.toString().startsWith("Tmp");
                    if (isNew) {
                        try {
                            const createdLayout = await Axios.post<ILayout>(`${Config.backend_uri}/layouts`, deepOmit(layoutToSave, ["_hid"]));
                            if (createdLayout.data) {
                                newHidLookup.push({old: layout._hid.toString(), new: createdLayout.data._hid.toString()})
                            }
                        } catch (e) {
                            const msg = "Error creating a layout";
                            console.error(msg, e);
                            errors.push(msg);
                        }
                    }

                    if (!isNew) {
                        try {
                            await Axios.put<ILayout>(`${Config.backend_uri}/layouts/${layoutToSave._hid.toString()}`, layoutToSave);
                        } catch (e) {
                            const msg = "Error updating a layout";
                            console.error(msg, e);
                            errors.push(msg);
                        }
                    }
                }
            }

            // Save the form
            setSaveDialogText(t("Saving the form"));
            const formToSave = {
                ...formSnapshot,
                entity: formSnapshot.entity._hid.toString(),
                layouts: layoutsSnapshot.map(layout => ({
                    layout: hidLookup(layout._hid.toString()),
                    for: layout.for ? hidLookup(layout.for) : undefined,
                    elements: elementsSnapshot.filter(elem => elem.layoutHid === layout._hid.toString()).map(element => {
                        const hid = hidLookup(element.configuration._hid.toString());
                        return {
                            element: hid,
                            region: element.region,
                        }
                    })
                })),
            }

            if (!formToSave._hid) {
                try {
                    await Axios.post<IValues>(`${Config.backend_uri}/forms`, formToSave);
                } catch (e) {
                    const msg = "Error creating the form";
                    console.error(msg, e);
                    errors.push(msg);
                }
            }

            if (formToSave._hid) {
                try {
                    await Axios.put<IValues>(`${Config.backend_uri}/forms/${formToSave._hid.toString()}`, formToSave);
                } catch (e) {
                    const msg = "Error updating the form";
                    console.error(msg, e);
                    errors.push(msg);
                }
            }

        } catch (e) {
            const msg = "An unexpected error occurred";
            console.error(msg, e);
            errors.push(msg);
        }

        if (errors.length > 0) {
            setSaveErrors(errors);
            setSaveDialogStatus("error");
            setSaveDialogText(t("Some changes could not be saved"));
        } else {
            setSaveDialogStatus("success");
            setSaveDialogText(t("Saved your changes successfully"));
        }
    }


    const layoutElements = useMemo(() => {
        const output = elements.map(elem => {
            const untrackedElement = getUntrackedObject(elem);    
            return {
                component: <FormDesignerFieldPreview element={untrackedElement ? untrackedElement : elem} />,
                ...untrackedElement ? untrackedElement : elem,
            }
        }).filter(elem => elem.layoutHid === layout._hid.toString());
        return output;
    }, [elements, layout._hid]);

    const onReorder = (dragId: string, targetId: string, position: "before" | "after") => {
        dispatch({ type: "ELEMENT_REORDER", id: dragId, targetId, position });
    };

    const closeFieldEdit = () => {
        dispatch({
            type: "CLOSE_EDIT_FIELD",
        })
    }



    return <Box onMouseDown={closeFieldEdit} sx={{height: "100%"}}>
        <Section>
            <SectionHeader
                title={form.label}
                subtitle={form.description}
                actionsLeft={
                    <IconButton onClick={() => setFormSettingsOpen(true)} size="small">
                        <EditIcon />
                    </IconButton>
                }
                actions={<>
                    <Button onClick={submit}><T>Save</T></Button>
                </>}
            />
            <SectionContent>
                <SidebarRight
                    id={"formDesignerSidebar"}
                    open={true}
                    sidebar={<Box onMouseDown={e => e.stopPropagation()}><FormDesignerSidebar /></Box>}
                >
                    <>
                        <Box sx={{mb: 2}}>
                            <ToggleButtonGroup
                                value={designerMode}
                                exclusive
                                onChange={(_, value) => value && dispatch({type: "SET_DESIGNER_MODE", mode: value})}
                                size="small"
                            >
                                <ToggleButton value="fields"><T>Edit Fields</T></ToggleButton>
                                <ToggleButton value="layout"><T>Edit Layout</T></ToggleButton>
                            </ToggleButtonGroup>
                        </Box>
                        <FormProvider
                            name="formEdit"
                            _hid={"formEdit"}
                            layouts={[]}
                            schema={{}}
                            values={{_hid: ""}}
                            user={user}
                        >
                            <LayoutDesigner
                                layout={layout}
                                onPlace={onPlace}
                                onChange={layoutChange}
                                elements={layoutElements}
                                actionRef={layoutRef}
                                hideLayoutControls={designerMode === "fields"}
                                disableDrag={designerMode === "layout"}
                                onReorder={onReorder}
                                defaultMeta={{
                                    bundle: layout.bundle,
                                    label: `Form Layout for ${layout.label}`,
                                    name: camelCase(`formLayout ${layout.name}`),
                                }}
                            />
                        </FormProvider>
                    </>

                </SidebarRight>
                
            </SectionContent>
            
            <Dialog open={formSettingsOpen} onClose={() => setFormSettingsOpen(false)} sx={{
                '& .MuiDialogContent-root': {
                    minWidth: 400,
                },
            }}>
                <DialogTitle>
                    <T>Form Settings</T>
                </DialogTitle>
                <DialogContent>
                    <FormDesignerSidebarFormEdit actionRef={formSettingsActionRef} onSaved={() => setFormSettingsOpen(false)} />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setFormSettingsOpen(false)}><T>Close</T></Button>
                    <Button onClick={() => formSettingsActionRef.current?.saved()}><T>Save</T></Button>
                </DialogActions>
            </Dialog>

            <Dialog open={saveDialogStatus !== "none"} sx={{
                '& .MuiDialogContent-root': {
                    minWidth: 400,
                  },
            }}>
                <DialogTitle>
                    <T>Saving Form</T>
                </DialogTitle>
                <DialogContent>
                    {saveDialogText}
                    {saveErrors.length > 0 && (
                        <Alert severity="error" sx={{mt: 2}}>
                            {saveErrors.map((err, i) => <div key={i}>{err}</div>)}
                        </Alert>
                    )}
                </DialogContent>
                {(saveDialogStatus === "success" || saveDialogStatus === "error") && <DialogActions>
                    <Button onClick={() => { setSaveDialogStatus("none"); setSaveErrors([]); }}><T>Continue Editing</T></Button>
                    {saveDialogStatus === "success" && <Button><T>Add a Menu</T></Button>}
                </DialogActions>}
            </Dialog>
        </Section>
    </Box>;
}