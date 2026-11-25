/**
 * @file Handles the rendering of one hierarchical layer of fields: one FieldDisplay per schema
 * field, laid out by the layer's layout (or stacked without one) as a display host, so a placement's
 * read widget (`displayWidget`) wins over its `widget`. The label placement reaches the
 * fields through the field presentation cascade (host `FieldPresentationBoundary`, slot and placement
 * `FieldPresentationProvider`s, read with `useFieldPresentation`). While the viewer shows the empty
 * fields of a layer that hides them, empty fields show their labels too (RevealEmptyLabelsContext). Each field
 * reports whether its value is empty (`isEmptyValue`), so a top-level layer that hides empty fields
 * can drop them; nested layers never hide. Stacked without a layout, the fields see no page-area
 * targets, like inside a `Layout`: a layout nested in a field never renders into the page header or
 * the page's sidebar rail.
 */

import React from "react";
import Layout, { type ILayoutHostElement } from "../layout/Layout";
import FieldDisplay from "../fields/FieldDisplay";
import { PageAreaTargetProvider } from "../../ui/section/PageAreaTargetContext";
import { get } from "lodash";
import isEmptyValue from "../../utils/isEmptyValue";
import type { FieldPath, HerpId, IFieldsDisplayDefaultConfiguration, ISchema, IValues, LayoutField } from "herp-types";
import { FieldRowList } from "herp-ui";
import { useAtomValue } from "jotai";
import { showEmptyFieldsAtom } from "../../app/AppContext";
import { RevealEmptyLabelsContext } from "../fields/displayWidgets/FieldDisplayLabel";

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
    /** Display config handed to every field of this layer — from nested widget
     *  callers (document/block widgets forward their own). Host defaults do NOT
     *  travel here; they come from the host's FieldPresentationBoundary. */
    display?: IFieldsDisplayDefaultConfiguration;
    /** Code-only slot overrides forwarded to the Layout renderer (already
     *  resolved to nodes for this record). */
    slotOverrides?: Record<string, React.ReactNode>;
    /** Hide the empty fields of this layer (only the display page's top-level layer gets it;
     *  nested layers rendered by document/block widgets never pass it). */
    hideEmptyFields?: boolean;
}


export default function DisplayFieldsLayer (props: Props) {
    const {schema, layouts, values, display, slotOverrides, hideEmptyFields} = props;
    const path = props.path ? props.path : [];

    const fields: Array<ILayoutHostElement> = [];

    Object.entries(schema).forEach(([fieldName, field]) => {
        const value = get(values, [...path, fieldName]);
        const fieldElement = <FieldDisplay
            key={[...path, fieldName].join(".")}
            widget={field.defaultDisplayWidget}
            value={value}
            display={{_hid: "", ...(display ? display : {})}}
            field={field}
        />;
        let component = fieldElement;

        fields.push({
            hid: field._hid,
            key: [...path, fieldName].join("."),
            component,
            empty: isEmptyValue(field, value),
        });
    });

    // The viewer switched the empty fields of this display back on: their labels show too.
    const showEmpty = useAtomValue(showEmptyFieldsAtom);
    const revealsEmpty = hideEmptyFields === true && showEmpty;

    const layer = <>
        {/* Without a layout the fields stack; a layer hiding empty fields still goes through the
            dispatcher, whose layout-less branch drops them. */}
        {(layouts || hideEmptyFields) && <Layout configuration={layouts ?? []} elements={fields} slotOverrides={slotOverrides} host="display" hideEmpty={hideEmptyFields} />}
        {!layouts && !hideEmptyFields && <PageAreaTargetProvider value={null}><FieldRowList>{fields.map(field => field.component)}</FieldRowList></PageAreaTargetProvider>}
    </>;
    return revealsEmpty ? <RevealEmptyLabelsContext.Provider value>{layer}</RevealEmptyLabelsContext.Provider> : layer;

}
