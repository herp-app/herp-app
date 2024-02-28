import Section from "../../../../ui/section/Section";
import SectionHeader from "../../../../ui/section/SectionHeader";
import SectionContent from "../../../../ui/section/SectionContent";
import T, { t } from "../../../../components/translation/Translation";
import { useDataContextById } from "../../../../app/dataContext/DataContext";
import { IEntity, IFormResponse } from "../../../../components/forms/IForm";
import useConfiguration from "../../../../utils/useConfiguration";
import LayoutDesigner from "../layouts/LayoutDesigner";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,} from "@mui/material";
import SidebarRight from "../../../../ui/SidebarRight";
import { OnPlace } from "../layouts/LayoutDesignerContext";
import { useContext, useMemo, useRef, useState, } from "react";
import { LayoutDesignerActionRef } from "../layouts/LayoutDesignerAction";
import { ILayout } from "../../../../components/layout/ILayout";
import { FormDesignerProvider, IFormDesignerFieldConfiguration, IFormDesignerFieldType, useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext";
import FormDesignerSidebar from "./FormDesignerSidebar";
import FormDesignerFieldPreview from "./FormDesignerFieldPreview";
import { FormProvider } from "../../../../components/forms/formContext/FormContext";
import { UsersContext } from "../../../../components/user/UserContext";
import { getUntrackedObject } from "react-tracked";
import { deepOmit, eachValueDeep, getHid, isOfType } from "../../../../utils/helper";
import { IField } from "../../../../components/fields/IFields";
import Axios from "axios";
import Config from "../../../../Config";
import { IValues } from "../../../../app/IApp";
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

    const {data: form} = useConfiguration<IFormResponse>(`/forms/${contentId}`);
    const {data: fieldTypes} = useConfiguration<Array<IFormDesignerFieldType>>("/fields/types");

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
    const {elements, formConfiguration: form, layouts} = useFormDesignerState();
    const defaultLayout = getUntrackedObject(form.layouts?.find(layout => layout.for === undefined));
    const generatedLayout = useRef<ILayout>(getNewLayout({
        bundle: form.bundle,
        label: `Form Layout for ${form.label}`,
        name: camelCase(`formLayout ${form.name}`),
    }));
    const layout = defaultLayout ? defaultLayout.layout : generatedLayout.current;
    const dispatch = useFormDesignerDispatch();
    const layoutRef = useRef<LayoutDesignerActionRef>(null);
    const {user} = useContext(UsersContext);
    const [saveDialogText, setSaveDialogText] = useState<string>();
    const [saveDialogStatus, setSaveDialogStatus] = useState<"saving" | "success" | "none">("none");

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
    }

    const layoutChange: (layout: ILayout) => void = (layout) => {
        dispatch({type: "LAYOUT_SET", layout});
    };

    const submit = async () => {
        setSaveDialogStatus("saving");

        let newFieldsOnRootLevelForEntity: {[key: string]: string} = {}; // this stores the new field names and hid combinations to update the entity
        let newHidLookup: Array<{new: string; old: string}> = [];

        const hidLookup = (old: string): string => {
            const found = newHidLookup.find(entry => entry.old === old);
            if (found) {
                return found.new;
            }
            return old;
        }


        // create or update fields. Reverse to first save the fields that have parents because they are added afterwards. Reverse saves first the fields of e.g. documents so that they can get a valid hid to set this hid to the document fields via hidLookup
        const fields = cloneDeep(getUntrackedObject(elements));
        for (let field of fields ? fields.reverse() : []) {

            const fieldToSave = eachValueDeep(field.configuration, (value) => {
                return typeof value === "string" ? hidLookup(value) : value
            });
            
            if (field.isNew) {
                // Create fields
                let valuesToSend = {...fieldToSave} as Omit<IValues, "_hid">;
                delete valuesToSend._hid;
                try {
                    setSaveDialogText(t("Saving field %field%", {"%field%": fieldToSave.label}));
                    const createdField = await Axios.post<IField>(`${Config.backend_uri}/fields`, valuesToSend);

                    if (createdField.data) {
                        newHidLookup.push({old: fieldToSave._hid.toString(), new: createdField.data._hid.toString()});
                        
                        // add only root fields to the entity.
                        if (field.parent === form.entity._hid.toString()) {
                            newFieldsOnRootLevelForEntity[camelCase(createdField.data.name)] = createdField.data._hid.toString();
                        }
                    }
                } catch (e) {
                    console.log("Error creating a field", valuesToSend)
                }
            }

            if (!field.isNew && fieldToSave._hid.toString()) {
                // Update fields
                setSaveDialogText(t("Updating field %field%", {"%field%": fieldToSave.label}));
                try {
                    await Axios.put<IField>(`${Config.backend_uri}/fields/${fieldToSave._hid.toString()}`, fieldToSave);
                } catch (e) {
                    console.log("Error updating a field", fieldToSave);
                }
            }
        }
        
        //update Entity
        if (Object.keys(newFieldsOnRootLevelForEntity).length > 0) {
            setSaveDialogText(t("Adding new fields to entity"));
            const entity = await Axios.get<IEntity>(`${Config.backend_uri}/entities/${getHid(form.entity._hid)}`);
            const editEntity = {
                ...entity.data,
                fields: {
                    ...entity.data.fields,
                    ...newFieldsOnRootLevelForEntity,
                }
            }
    
            try {
                await Axios.put<IEntity>(`${Config.backend_uri}/entities/${getHid(form.entity)}`, editEntity);
            } catch (e) {
                console.log("Error updating the Entity", editEntity);
            }
        }



        // Multiple layouts per document?
        try {
            for (const layout of layouts) {
                if (layout.bundle !== "system") {
                    setSaveDialogText(t("Saving layouts"));

                    const layoutToSave = eachValueDeep(layout, (value) => {
                        return typeof value === "string" ? hidLookup(value) : value
                    });
                    
                    const isNew = !layout._hid || layout._hid.toString().startsWith("Tmp");
                    // create layout
                    if(isNew) {
                        try {
                            const createdLayout = await Axios.post<ILayout>(`${Config.backend_uri}/layouts`,  deepOmit(layoutToSave, ["_hid"]));
                            if (createdLayout.data) {
                                newHidLookup.push({old: layout._hid.toString(), new: createdLayout.data._hid.toString()})
                            }
                        } catch (e) {
                            console.log("Error creating a layout", layoutToSave);
                        }
                    }
    
                    // update layout
                    if (!isNew) {
                        try {
                            await Axios.put<ILayout>(`${Config.backend_uri}/layouts/${layoutToSave._hid.toString()}`, layoutToSave);
                        } catch (e) {
                            console.log("Error updating a layout", layoutToSave);
                        }
                    }
                }
            }
            

            // Update the form
            setSaveDialogText(t("Saving the form"));
            const formToSave = {
                ...form,
                entity: form.entity._hid.toString(),
                layouts: layouts.map(layout => ({
                    layout: hidLookup(layout._hid.toString()),
                    for: layout.for ? hidLookup(layout.for) : undefined,
                    elements: elements.filter(elem => elem.layoutHid === layout._hid.toString()).map(element => {
                        const hid = hidLookup(element.configuration._hid.toString());
                        return {
                            element: hid,
                            region: element.region,
                        }
                    })
                })),
            }

            // create the form
            if(!formToSave._hid) {
                console.log("Create form", formToSave);
                try {
                    await Axios.post<IValues>(`${Config.backend_uri}/forms`, formToSave);
                } catch (e) {
                    console.log("Error creating a form", formToSave);
                }
            }

            // update layout
            if (formToSave._hid) {
                try {
                    await Axios.put<IValues>(`${Config.backend_uri}/forms/${formToSave._hid.toString()}`, formToSave);
                } catch (e) {
                    console.log("Error updating a form", formToSave);
                }
            }

        } catch (e) {
            console.log("An error occured", e);
        }
        
        setSaveDialogStatus("success");
        setSaveDialogText(t("Saved your changes successfully"));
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

    const closeFieldEdit = () => {
        dispatch({
            type: "CLOSE_EDIT_FIELD",
        })
    }



    return <Section>
            <SectionHeader
                title={t(`Change Form {{t(${form.label})}}`)}
                subtitle="Change forms, displays or views of this entity"
                actions={<>
                    <Button onClick={submit}><T>Save</T></Button>
                </>}
            />
            <SectionContent>
                <SidebarRight
                    id={"formDesignerSidebar"}
                    open={true}
                    sidebar={<FormDesignerSidebar />}
                >
                    <Box onClick={closeFieldEdit}>
                        <FormProvider
                            name="formEdit"
                            hid={"formEdit"}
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
                                defaultMeta={{
                                    bundle: layout.bundle,
                                    label: `Form Layout for ${layout.label}`,
                                    name: camelCase(`formLayout ${layout.name}`),
                                }}
                            />
                        </FormProvider>
                    </Box>

                </SidebarRight>
                
            </SectionContent>
            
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
                </DialogContent>
                {saveDialogStatus === "success" && <DialogActions>
                    <Button onClick={() => setSaveDialogStatus("none")}><T>Continue Editing</T></Button>
                    <Button><T>Add a Menu</T></Button>
                </DialogActions>}
            </Dialog>
        </Section>;
}