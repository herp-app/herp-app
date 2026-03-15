/**
 * @file Handles the rendering of one hierarchical layer of fields
 */

import React from "react";
import Layout2 from "../layout2/Layout2";
import FieldDisplay from "../fields/FieldDisplay";
import { get } from "lodash";
import type { FieldPath, HerpId, IFieldsDisplayDefaultConfiguration, ISchema, IValues, Layout2Field } from "herp-types";

type Props = {
    schema: ISchema;
    layoutElementId?: HerpId; // Element id to select layout from layout pool
    layouts2?: Layout2Field;
    path?: FieldPath;
    values: IValues;
    display?: IFieldsDisplayDefaultConfiguration;
}


export default function DisplayFieldsLayer (props: Props) {
    const {schema, layoutElementId, layouts2, values, display} = props;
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
        {layouts2 && <Layout2 configuration={layouts2} elements={fields} forElement={layoutElementId} />}
        {!layouts2 && fields.map(field => field.component)}
    </>

}
