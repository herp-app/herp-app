import type { FieldPath, HerpId, ISchema, LayoutField } from "herp-types";
import type { IFormOverrides } from "../FormInterfaces";
import { Box } from "@mui/material";
import React, { useMemo } from "react";
import Layout, { LayoutRailPage } from "../../layout/Layout";
import { useFormConfiguration, useFormInitialValues, useFormLayouts } from "../formContext/FormContext";
import { get } from "lodash";
import { isFieldInputDisabled } from "../../fields/FieldUtils";
import isEmptyValue from "../../../utils/isEmptyValue";
import Field from "./Field";
import { PageAreaTargetProvider, usePageAreaTargets } from "../../../ui/section/PageAreaTargetContext";

/**
 * @file Handles the rendering of one hierarchical layer of form fields: one Field per schema field,
 * laid out by the form's or the widget's layout (or stacked without one) as a form host, so a
 * placement's read widget (`displayWidget`) never replaces its input `widget`. Stacked without a
 * layout, the fields see no page-area targets, like inside a `Layout`: a layout nested in a field
 * never renders into the page header or the page's sidebar rail. For a host that shows no page of
 * its own (`railPage`, the form of a kanban card) the stacked fields are the page section of the
 * host's rail, as the page of a layout would be. On the top layer a field nobody can fill here (locked
 * or computed: `isFieldInputDisabled`) and stored empty counts as empty, so the layout hides it and
 * counts it in its card's "+N empty", as a display does (designer, 2026-11-25); such a field never
 * changes while the form is open, so its initial value decides.
 */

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
    const formConfiguration = useFormConfiguration();
    const initialValues = useFormInitialValues();

    const Wrapper: WrapperComponent = useMemo(() => listWrapper ? listWrapper : (props: {children: React.ReactElement}) => <Box sx={{width: "100%"}}>{props.children}</Box>, [listWrapper]);

    // Memoised on the schema and the path's string form: a fresh `path` array
    // per render defeated `React.memo` on every Field below, so typing in one
    // field re-rendered all of them.
    const pathKey = path.join(".");
    const fields = useMemo(() => {
        const basePath = pathKey ? pathKey.split(".") : [];
        return Object.entries(schema).map(([fieldName, field]) => {
            const fieldPath = [...basePath, fieldName];
            const key = fieldPath.join(".");
            const fieldElement = <Field
                path={fieldPath}
                key={key}
                fieldName={fieldName}
                field={field}
                overrides={overrides}
            />;
            return {
                hid: field._hid,
                key,
                component: fieldWrapper ? fieldWrapper({children: fieldElement, path: fieldPath}) : fieldElement,
                empty: !layoutElementId && isFieldInputDisabled(field, formConfiguration) && isEmptyValue(field, get(initialValues, fieldPath)),
            };
        });
    }, [schema, pathKey, overrides, fieldWrapper, layoutElementId, formConfiguration, initialValues]);
    
    // Top-level FieldsLayer (no layoutElementId) → form-level layout.
    // Nested FieldsLayer (layoutElementId set by FieldDocumentDefault /
    // FieldBlockDefault / FieldMultipleDefault / FieldMultipleOneLine) →
    // widget-level layout. Stack fallback if neither is configured.
    const layoutConfiguration = layoutElementId ? widgetLayout : layouts;

    // Only the top layer of a form sees the host's targets, every layer below gets none.
    const pageTargets = usePageAreaTargets();
    const railPage = pageTargets?.sidebarRail !== undefined ? pageTargets.railPage : undefined;
    const stacked = <PageAreaTargetProvider value={null}>{fields.map(field => <React.Fragment key={field.key}>{field.component}</React.Fragment>)}</PageAreaTargetProvider>;

    return <Wrapper>
            <>
                {layoutConfiguration && <Layout configuration={layoutConfiguration} elements={fields} host="form" />}
                {!layoutConfiguration && (railPage
                    ? <LayoutRailPage railPage={railPage} target={pageTargets?.sidebarRail ?? null} disabled={pageTargets?.disabled}>{stacked}</LayoutRailPage>
                    : stacked)}
            </>
        </Wrapper>

}
