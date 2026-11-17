import type { IFieldMultiple, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget } from "herp-types";
import { resolveLabelPlacement } from "herp-types/utils";
import fieldDisplayWidgets, { getDisplayWidgetById } from "./displayWidgets";
import type { DisplayWidgetComponent as DisplayWidgetComponentType } from "./displayWidgets/resolveDefaultDisplayWidget";
import { getAppDisplayWidget } from "./appWidgets/AppWidgetDisplay";
import { getHid, isOfType } from "../../utils/helper";
import FieldReferenceUser from "./displayWidgets/reference/FieldReferenceUser";
import FieldReferenceUsers from "./displayWidgets/reference/FieldReferenceUsers";
import useConfiguration from "../../utils/useConfiguration";
import { useResolvedField, useResolvedWidget, extractWidgetHid } from "../../sections/admin/designer/_shared/field/useResolved";
import { FieldPresentationScope, toLabelPlacement, useFieldPresentation } from "./fieldPresentation";

/**
 * @file Renders one field's value with its display widget: resolves the widget (placement override,
 * field default, field-type default, multiple/user special cases, app widget types), the field's
 * framing (placement override in `display.fieldDesign` → container field presentation) and its
 * label placement (instance setting → widget type default → container proposal → system default),
 * and provides both to the widget through a `FieldPresentationScope`. Nested
 * fields inherit the framing; the container's label proposal reaches only the sub-fields of a widget
 * that renders a document or block (`rendersDocument`), so a document's name, phone or country follow
 * the page's left labels while the document itself keeps its own label on top (designer, 2026-11-17);
 * other widgets reset the proposal for their subtree;
 * nested hosts without a framing of their own keep this field's (the scope's enclosing framing).
 * Inside a designer it shows unsaved field and widget edits live.
 */

function capitalizeFirstLetter(string: string): string {
    return string.charAt(0).toUpperCase() + string.slice(1);
}


type Props = {

} & IFieldsDisplayWidgetProps<any>;

export default function FieldDisplay (props: Props) {
    const { field: fieldProp, widget: configurationProp } = props;
    // Inside a designer (FormDesigner / DisplayDesigner / FieldEdit
    // preview) the displayed field + widget overlay any pending
    // `field:update` / `displayWidget:update` from DesignerSave's change-set
    // so config edits land in the canvas without a save round-trip. Outside
    // a designer (runtime Display rendering) the hooks fall back to the
    // embedded `props.field` / `props.widget` — runtime behaviour unchanged.
    const fieldHid = String(fieldProp?._hid ?? '');
    const resolvedField = useResolvedField(fieldHid, fieldProp);
    const field = resolvedField ?? fieldProp;

    // `widget` (configurationProp) may arrive as either an embedded IFieldWidget
    // object OR a bare hid string — e.g. `FieldBlockContent` injects per-variant
    // overrides as `defaultDisplayWidget: <hid string>`, and DisplayFieldsLayer
    // forwards `field.defaultDisplayWidget` straight into `widget`. Resolve
    // both shapes uniformly via `extractWidgetHid` so the runtime lookup
    // (`getDisplayWidgetById(widgetType)`) actually fires for a string ref
    // instead of falling through to the field-type default.
    const widgetHid = configurationProp
        ? (extractWidgetHid(configurationProp) ?? '')
        : (extractWidgetHid(field?.defaultDisplayWidget) ?? '');
    const embeddedWidget = (typeof configurationProp === 'object'
        ? configurationProp as IFieldWidget | undefined
        : undefined)
        ?? (typeof field?.defaultDisplayWidget === 'object'
            ? field.defaultDisplayWidget as IFieldWidget | undefined
            : undefined);
    const resolvedWidget = useResolvedWidget(widgetHid, 'display', embeddedWidget);
    // Runtime fallback: a per-variant override (or any other path that
    // forwards just a hid) leaves us with `widgetHid` but no embedded object
    // and no designer-scope resolution. Fetch the widget so the widgetType
    // is available for the component lookup below. Skip the fetch when
    // we've already got an object (the common case from a loaded display).
    const needsFetch = !!widgetHid
        && !resolvedWidget
        && !embeddedWidget
        && !widgetHid.startsWith('__tmp_')
        && !widgetHid.startsWith('__sim_');
    const { data: fetchedWidget } = useConfiguration<IFieldWidget>(
        needsFetch ? `/fieldWidgets/${widgetHid}` : undefined,
    );
    const configuration = resolvedWidget ?? fetchedWidget ?? configurationProp;

    // Effective field-design (box) mode. The per-placement override in the display
    // config wins (merged by Layout; table rows pass the view default the same way);
    // otherwise inherit the context — opened by the host boundary, re-provided by a
    // structural slot, and by this component for nested fields (e.g. a multiple
    // field's items keep the same framing). The default lives on the context.
    // Also the nearest container proposal for the label placement (placement > slot > host).
    const { fieldDesign: inheritedDesign, labelProposal } = useFieldPresentation();
    const fieldDesign = props.display?.fieldDesign ?? inheritedDesign;

    // Defensive guard (after all hooks have run): a parent renderer can hand
    // down an incomplete field descriptor — `FieldMultipleDefault` passes
    // `field.items` straight through, which during a shallow populate or a
    // mid-fetch tick can be `undefined` or a bare hid string. Accessing
    // `field.fieldType` then crashes `capitalizeFirstLetter` below, the
    // subtree errors, React retries → cascade of identical errors.
    if (!field || typeof field !== 'object' || !field.fieldType) {
        return null;
    }

    let DisplayWidgetComponent: DisplayWidgetComponentType = fieldDisplayWidgets.FieldDefaultDefault;
    const widgetPrefix = "Field";
    const fieldType = capitalizeFirstLetter(field.fieldType);

    // load the default widget of the field type
    if (fieldDisplayWidgets.hasOwnProperty(widgetPrefix + fieldType + "Default")) {
        DisplayWidgetComponent = fieldDisplayWidgets[widgetPrefix + fieldType + "Default"];
    }

    // Special Case: Reference Field references to user => switch default widget
    if (isOfType<IFieldReference>(field, "fieldType", "reference")) {
        if (field.reference.type === "Content__system__users") {
            DisplayWidgetComponent = FieldReferenceUser;
        }
    }

    if (configuration?._hid) {
        const displayWidget = configuration as IFieldWidget;
        // A hid the static registry does not know is an app-provided widget type (or a stale
        // hid): the app wrapper loads the bundle, or falls back to the default widget.
        const widgetTypeHid = getHid(displayWidget.widgetType);
        DisplayWidgetComponent = getDisplayWidgetById(widgetTypeHid) ?? getAppDisplayWidget(widgetTypeHid);
    }

    // If field is a multiple field try to find a multiple field display widget based on the items fieldType
    if (isOfType<IFieldMultiple>(field, "items") && field.fieldType === "multiple") {
        if (typeof field.items !== "string") {
            const itemFieldType = capitalizeFirstLetter(field.items.fieldType);
    
            if (fieldDisplayWidgets.hasOwnProperty(widgetPrefix + fieldType + itemFieldType + "Default")) {
                DisplayWidgetComponent = fieldDisplayWidgets[widgetPrefix + fieldType + itemFieldType + "Default"];
            }

            // Special Case: Reference Field references to user => switch default widget
            if (isOfType<IFieldReference>(field.items, "fieldType", "reference")) {
                if (field.items.reference.type === "Content__system__users") {
                    DisplayWidgetComponent = FieldReferenceUsers;
                }
            }
        }

        // Check if a custom displayWidget is set for multiple. If yes try to load this one and replace the default
        // if (field.items.viewWidget && field.items.viewWidget.name) {
        //     const itemsDisplayWidget = capitalizeFirstLetter(field.items.viewWidget.name);
        //     if (fieldDisplayWidgets.hasOwnProperty(widgetPrefix + fieldType + itemFieldType + itemsDisplayWidget)) {
        //         DisplayWidgetComponent = fieldDisplayWidgets[widgetPrefix + fieldType + itemFieldType + itemsDisplayWidget];
        //     }
        // }
    }

    // Label placement of this field: instance setting > widget type default (static on the component,
    // absent = inherit) > container proposal > DEFAULT_LABEL_PLACEMENT.
    const instancePlacement = typeof configuration === "object" && configuration
        ? toLabelPlacement((configuration as IFieldWidget).configuration?.labelPlacement)
        : undefined;
    const labelPlacement = resolveLabelPlacement({ instance: instancePlacement, type: DisplayWidgetComponent.labelPlacement, proposal: labelProposal });

    // Hosts and content rendered inside this field without a framing of their own keep it. The
    // sub-fields of a document or block follow the container's proposal (a page with left labels
    // shows them left too); every other widget resets the proposal for its subtree.
    return (
        <FieldPresentationScope fieldDesign={fieldDesign} labelPlacement={labelPlacement} keepLabelProposal={!!DisplayWidgetComponent.rendersDocument}>
            <DisplayWidgetComponent
                {...props}
                field={field}
                widget={configuration}
            />
        </FieldPresentationScope>
    );


}