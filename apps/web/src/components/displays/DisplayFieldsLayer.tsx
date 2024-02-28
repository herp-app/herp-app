/**
 * @file Handles the rendering of one hierarchical layer of fields
 */

import React from "react";
import { HerpId, IValues } from "../../app/IApp";
import { ISchema } from "../fields/ISchema";
import Layout from "../layout/Layout";
import FieldDisplay from "../fields/FieldDisplay";
import { LayoutField } from "../layout/ILayout";
import { FieldPath } from "../menus/IMenu";
import { get } from "lodash";
import { IFieldsDisplayDefaultConfiguration } from "../fields/IFields";

type Props = {
    schema: ISchema;
    layoutElementId?: HerpId; // Element id to select layout from layout pool
    layouts?: LayoutField;
    path?: FieldPath;
    values: IValues;
    display?: IFieldsDisplayDefaultConfiguration;
}


export default function DisplayFieldsLayer (props: Props) {
    const {schema, layoutElementId, layouts, values, display} = props;
    const path = props.path ? props.path : [];

    const fields: Array<{hid: HerpId, key?: string, component: React.ReactElement}> = [];

    Object.entries(schema).forEach(([fieldName, field]) => {
        const fieldElement = <FieldDisplay 
            key={[...path, fieldName].join(".")}
            widget={field.defaultDisplayWidget} 
            value={get(values, [...path, fieldName])} 
            display={{_hid: "", ...(display ? display : {})}} 
            field={field} 
        />;
        let component = fieldElement;

        fields.push({
            hid: field._hid,
            key: [...path, fieldName].join("."),
            component,
        });
    });

    return <>
        {layouts && <Layout configuration={layouts} elements={fields} forElement={layoutElementId} />}
        {!layouts && fields.map(field => field.component)}
    </>

}