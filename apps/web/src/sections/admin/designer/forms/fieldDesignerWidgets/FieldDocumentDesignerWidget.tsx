import { Card, CardContent, FormHelperText, Typography } from "@mui/material";
import { camelCase } from "lodash";
import { useCallback, useMemo } from "react";
import { getUntrackedObject } from "react-tracked";
import { IFieldDocument } from "../../../../../components/fields/types/IFieldDocuments";
import { ILayout } from "../../../../../components/layout/ILayout";
import { capitalizeFirstLetter, getHid } from "../../../../../utils/helper";
import { getNewLayout } from "../../layouts/LayoutDataGenerator";
import LayoutDesigner from "../../layouts/LayoutDesigner";
import { OnPlace } from "../../layouts/LayoutDesignerContext";
import { IFormDesignerFieldConfiguration, useFormDesignerDispatch, useFormDesignerState } from "../FormDesignerContext";
import FormDesignerFieldPreview from "../FormDesignerFieldPreview";

type Props = {
    element: IFormDesignerFieldConfiguration<IFieldDocument>;
}

let generatedLayout: ILayout;

export default function FieldDocumentDesignerWidget(props: Props) {
    const {element} = props;
    const field = element.configuration;
    const {formConfiguration, elements, layouts} = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();

    const layoutOfDocument = formConfiguration.layouts?.find(layout => layout.for && getHid(layout.for).toString() === element.configuration._hid);
    const layoutOfDocumentEdited = layouts.find(layout => layout.for === element.configuration._hid);
    if (!generatedLayout) {
        generatedLayout = getNewLayout({bundle: field.bundle, name: camelCase(`layout${capitalizeFirstLetter(field.name)}`), label: `Layout for ${field.label}`});
    }
    const layoutTracked = useMemo(() => layoutOfDocumentEdited ? layoutOfDocumentEdited 
                                                        : layoutOfDocument ? layoutOfDocument.layout 
                                                        : generatedLayout
    , [layoutOfDocument, layoutOfDocumentEdited]);
    const layoutUntracked = getUntrackedObject(layoutTracked);
    const layout = layoutUntracked ? layoutUntracked : layoutTracked;

    const elementsForThisDocument = elements.map(elem => {
        const untrackedElement = getUntrackedObject(elem);    
        return {
            component: <FormDesignerFieldPreview element={untrackedElement ? untrackedElement : elem} />,
            ...untrackedElement ? untrackedElement : elem,
        }
    });

    const layoutChange: (layout: ILayout) => void = (layout) => {
        dispatch({
            type: "LAYOUT_SET", 
            layout: {
                ...layout,
                for: element.configuration._hid.toString(),
                name: camelCase("layout" + capitalizeFirstLetter(field.name)),
                label: "Layout for " + field.label,
            }
        });
    };

    const onPlace: OnPlace = useCallback(({region, item}) => {
        const data = item as IFormDesignerFieldConfiguration;
        dispatch({
            type: "ELEMENT_SET",
            element: {
                region: region,
                id: data.id,
                configuration: data.configuration,
                isNew: data.isNew,
                layoutHid: layout._hid.toString(),
                parent: element.configuration._hid.toString(),
            }
        });

        dispatch({
            type: "LAYOUT_SET", 
            layout: {
                ...layout,
                name: camelCase("formLayout" + capitalizeFirstLetter(data.configuration.name)),
                label: "Layout for " + data.configuration.label,
            }
        });

    }, [dispatch, element, layout]);

    if (!field) {
        return null;
    }

    const widget = field.defaultInputWidget;


    return <Card>
        <CardContent>
            {!widget?.configuration.hideLabel && <Typography>{field.label}</Typography>}
            {field.description && <FormHelperText sx={{ml: 0}}>{field.description}</FormHelperText>}

            <LayoutDesigner
                elements={elementsForThisDocument.filter(elem => elem.layoutHid === layout._hid.toString())}
                layout={layout}
                defaultMeta={{
                    bundle: field.bundle,
                    label: `Document Layout for ${field.label}`,
                    name: camelCase(`formLayout ${field.name}`),
                }}
                onPlace={onPlace}
                onChange={layoutChange}
            />
        </CardContent>
    </Card>
}