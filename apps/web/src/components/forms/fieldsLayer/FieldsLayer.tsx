/**
 * @file Handles the rendering of one hierarchical layer of fields
 */

import type { FieldPath, HerpId, ISchema, LayoutField } from "herp-types";
import type { IFormOverrides } from "../FormInterfaces";
import { Box } from "@mui/material";
import React, { useMemo } from "react";
import Layout from "../../layout/Layout";
import { useFormLayouts } from "../formContext/FormContext";
import Field from "./Field";
type WrapperComponent = (props: {children: React.ReactElement }) => React.ReactElement

type Props = {
    schema: ISchema;
    /** When set, this FieldsLayer is rendering a nested document/block/multiple
     *  and should use the widget-level layout instead of the form's top-level
     *  one. The hid value itself is no longer used for matching (the `for`
     *  mechanism is gone); only its presence/absence matters. */
    layoutElementId?: HerpId;
    /** Widget-level layout (from `widget.configuration.layout`) — used when
     *  rendering a nested field. */
    widgetLayout?: LayoutField;
    path?: FieldPath;
    fieldWrapper?: (props: {children: React.ReactElement, path: FieldPath}) => React.ReactElement;
    listWrapper?: WrapperComponent;
    overrides?: IFormOverrides;
}


export default function FieldsLayer (props: Props) {
    const {schema, layoutElementId, widgetLayout, fieldWrapper, listWrapper, overrides} = props;
    const path = props.path ? props.path : [];
    const layouts = useFormLayouts();

    const Wrapper: WrapperComponent = useMemo(() => listWrapper ? listWrapper : (props: {children: React.ReactElement}) => <Box sx={{width: "100%"}}>{props.children}</Box>, [listWrapper]);

    const fields: Array<{hid: HerpId, key?: string, component: React.ReactElement}> = [];

    Object.entries(schema).forEach(([fieldName, field]) => {
        const fieldElement = <Field
            path={[...path, fieldName]}
            key={[...path, fieldName].join(".")}
            fieldName={fieldName}
            field={field}
            overrides={overrides}
        />;
        let component = fieldElement;

        if (fieldWrapper) {
            component = fieldWrapper({children: fieldElement, path: [...path, fieldName]});
        }

        fields.push({
            hid: field._hid,
            key: [...path, fieldName].join("."),
            component,
        });
    });
    
    // Top-level FieldsLayer (no layoutElementId) → form-level layout.
    // Nested FieldsLayer (layoutElementId set by FieldDocumentDefault /
    // FieldBlockDefault / FieldMultipleDefault / FieldMultipleOneLine) →
    // widget-level layout. Stack fallback if neither is configured.
    const layoutConfiguration = layoutElementId ? widgetLayout : layouts;

    return <Wrapper>
            <>
                {layoutConfiguration && <Layout configuration={layoutConfiguration} elements={fields} />}
                {!layoutConfiguration && fields.map(field => <React.Fragment key={field.key}>{field.component}</React.Fragment>)}
            </>
        </Wrapper>

}
