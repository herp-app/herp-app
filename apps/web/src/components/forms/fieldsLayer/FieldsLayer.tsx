/**
 * @file Handles the rendering of one hierarchical layer of fields
 */

import type { FieldPath, HerpId, ISchema } from "herp-types";
import type { IFormOverrides } from "../FormInterfaces";
import { Box } from "@mui/material";
import React, { useMemo } from "react";
import { getUntrackedObject } from "react-tracked";
import Layout2 from "../../layout2/Layout2";
import { useFormState } from "../formContext/FormContext";
import Field from "./Field";

type WrapperComponent = (props: {children: React.ReactElement }) => React.ReactElement

type Props = {
    schema: ISchema;
    layoutElementId?: HerpId; // Element id to select layout from layout pool
    path?: FieldPath;
    fieldWrapper?: (props: {children: React.ReactElement, path: FieldPath}) => React.ReactElement;
    listWrapper?: WrapperComponent;
    overrides?: IFormOverrides;
}


export default function FieldsLayer (props: Props) {
    const {schema, layoutElementId, fieldWrapper, listWrapper, overrides} = props;
    const path = props.path ? props.path : [];
    const {layouts2} = useFormState();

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
    
    return <Wrapper>
            <>
                {layouts2 && <Layout2 configuration={layouts2} elements={fields} forElement={layoutElementId} />}
                {!layouts2 && fields.map(field => <React.Fragment key={field.key}>{field.component}</React.Fragment>)}
            </>
        </Wrapper>

}
