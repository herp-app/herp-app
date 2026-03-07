import type { OnPlace } from "../../layouts/LayoutDesignerContext";
import type { IFormDesignerFieldConfiguration } from "../FormDesignerContext";
import type { IFieldDocument, ILayout } from "herp-types";
import { Card, CardContent, FormHelperText, Typography } from "@mui/material";
import { useFormDesignerState, useFormDesignerDispatch } from "../FormDesignerContext";
import { camelCase } from "lodash";
import { useCallback, useMemo, useRef } from "react";
import { getUntrackedObject } from "react-tracked";
import { capitalizeFirstLetter, getHid } from "../../../../../utils/helper";
import { getNewLayout } from "../../layouts/LayoutDataGenerator";
import LayoutDesigner from "../../layouts/LayoutDesigner";
import FormDesignerFieldPreview from "../FormDesignerFieldPreview";

type Props = {
    element: IFormDesignerFieldConfiguration<IFieldDocument>;
}

export default function FieldDocumentDesignerWidget(props: Props) {
    const {element} = props;
    const field = element.configuration;
    const {formConfiguration, elements, layouts, designerMode} = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();

    const generatedLayoutRef = useRef<ILayout>(
        getNewLayout({bundle: field.bundle, name: camelCase(`layout${capitalizeFirstLetter(field.name)}`), label: `Layout for ${field.label}`})
    );

    const layoutOfDocument = formConfiguration.layouts?.find(layout => layout.for && getHid(layout.for).toString() === element.configuration._hid);
    const layoutOfDocumentEdited = layouts.find(layout => layout.for === element.configuration._hid);
    const layoutTracked = useMemo(() => layoutOfDocumentEdited ? layoutOfDocumentEdited
                                                        : layoutOfDocument ? layoutOfDocument.layout
                                                        : generatedLayoutRef.current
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
                for: element.configuration._hid.toString(),
                name: camelCase("formLayout" + capitalizeFirstLetter(data.configuration.name)),
                label: "Layout for " + data.configuration.label,
            }
        });

        if (data.isNew) {
            dispatch({ type: "EDIT_FIELD", id: data.id });
        }
    }, [dispatch, element, layout]);

    const onReorder = useCallback((dragId: string, targetId: string, position: "before" | "after") => {
        dispatch({ type: "ELEMENT_REORDER", id: dragId, targetId, position });
    }, [dispatch]);

    if (!field) {
        return null;
    }

    const widget = field.defaultInputWidget;


    return <Card>
        <CardContent>
            {!widget?.configuration?.hideLabel && <Typography>{field.label}</Typography>}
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
                onReorder={onReorder}
                hideLayoutControls={designerMode === "fields"}
                disableDrag={designerMode === "layout"}
            />
        </CardContent>
    </Card>
}