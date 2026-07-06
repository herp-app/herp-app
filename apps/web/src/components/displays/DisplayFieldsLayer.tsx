/**
 * @file Handles the rendering of one hierarchical layer of fields
 */

import React from "react";
import Layout from "../layout/Layout";
import FieldDisplay from "../fields/FieldDisplay";
import { get } from "lodash";
import type { FieldPath, HerpId, IFieldsDisplayDefaultConfiguration, ISchema, IValues, LayoutField } from "herp-types";

type Props = {
    schema: ISchema;
    /** Marker that this DisplayFieldsLayer renders a nested field (set by
     *  the document/reference display widgets). Kept as a prop so callers
     *  don't need to be touched; not consumed since the `for` mechanism is
     *  gone. */
    layoutElementId?: HerpId;
    layouts?: LayoutField;
    path?: FieldPath;
    values: IValues;
    display?: IFieldsDisplayDefaultConfiguration;
    /** Code-only slot overrides forwarded to the Layout renderer (already
     *  resolved to nodes for this record). */
    slotOverrides?: Record<string, React.ReactNode>;
}


export default function DisplayFieldsLayer (props: Props) {
    const {schema, layouts, values, display, slotOverrides} = props;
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
        {layouts && <Layout configuration={layouts} elements={fields} slotOverrides={slotOverrides} />}
        {!layouts && fields.map(field => field.component)}
    </>

}
