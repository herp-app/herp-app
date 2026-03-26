/**
 * @file Handles the rendering of one hierarchical layer of fields
 */

import type { FieldPath, HerpId, ISchema, LayoutField } from "herp-types";
import type { IFormOverrides } from "../FormInterfaces";
import { Box } from "@mui/material";
import React, { useMemo } from "react";
import { getUntrackedObject } from "react-tracked";
import Layout from "../../layout/Layout";
import { useFormState } from "../formContext/FormContext";
import { getHid } from "../../../utils/helper";
import Field from "./Field";
type WrapperComponent = (props: {children: React.ReactElement }) => React.ReactElement

type Props = {
    schema: ISchema;
    layoutElementId?: HerpId; // Element id to select layout from layout pool
    /** Widget-level layout for this document field (used when no form-level override exists) */
    widgetLayout?: LayoutField;
    path?: FieldPath;
    fieldWrapper?: (props: {children: React.ReactElement, path: FieldPath}) => React.ReactElement;
    listWrapper?: WrapperComponent;
    overrides?: IFormOverrides;
}


export default function FieldsLayer (props: Props) {
    const {schema, layoutElementId, widgetLayout, fieldWrapper, listWrapper, overrides} = props;
    const path = props.path ? props.path : [];
    const {layouts} = useFormState();

    const Wrapper: WrapperComponent = useMemo(() => listWrapper ? listWrapper : (props: {children: React.ReactElement}) => <Box sx={{width: "100%"}}>{props.children}</Box>, [listWrapper]);

    const fields: Array<{hid: HerpId, key?: string, component: React.ReactElement}> = [];

    Object.entries(schema).forEach(([fieldName, field]) => {
        const fieldUntracked = (getUntrackedObject(field as object) ?? field) as typeof field;
        const fieldElement = <Field 
            path={[...path, fieldName]} 
            key={[...path, fieldName].join(".")} 
            fieldName={fieldName} 
            field={fieldUntracked} 
            overrides={overrides}
        />;
        let component = fieldElement;

        if (fieldWrapper) {
            component = fieldWrapper({children: fieldElement, path: [...path, fieldName]});
        }

        fields.push({
            hid: fieldUntracked._hid,
            key: [...path, fieldName].join("."),
            component,
        });
    });
    
    // Priority: form-level layout (top-level or override) > widget layout > stack fallback
    const hasFormLayout = layouts && (!layoutElementId || layouts.some(c => c.for && getHid(c.for) === getHid(layoutElementId)));
    const layoutConfiguration = hasFormLayout ? layouts : widgetLayout;
    // Widget layouts don't have a `for` property — don't pass forElement when using them
    const effectiveForElement = hasFormLayout ? layoutElementId : undefined;

    return <Wrapper>
            <>
                {layoutConfiguration && <Layout configuration={layoutConfiguration} elements={fields} forElement={effectiveForElement} />}
                {!layoutConfiguration && fields.map(field => <React.Fragment key={field.key}>{field.component}</React.Fragment>)}
            </>
        </Wrapper>

}
