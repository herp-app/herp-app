import type { IFieldsDisplayWidgetProps, IFieldWidget } from "herp-types";
import { resolveLabelPlacement } from "herp-types/utils";
import { displayWidgetFor } from "./displayWidgets/displayWidgetFor";
import { getHid } from "../../utils/helper";
import useConfiguration from "../../utils/useConfiguration";
import { useResolvedField, useResolvedWidget, extractWidgetHid } from "../../sections/admin/designer/_shared/field/useResolved";
import { FieldPresentationScope, toLabelPlacement, useFieldPresentation } from "./fieldPresentation";

/**
 * @file Renders one field's value with its display widget: `displayWidgetFor` picks the widget
 * (placement override, field default, field-type default, multiple/user special cases, app widget
 * types). Its label placement (instance setting → widget type default → container proposal →
 * system default) is resolved here and provided to the widget through a `FieldPresentationScope`.
 * The container's label proposal reaches only the sub-fields of a widget
 * that renders a document or block (`rendersDocument`), so a document's name, phone or country follow
 * the page's left labels while the document itself keeps its own label on top (designer, 2026-11-17);
 * other widgets reset the proposal for their subtree.
 * Inside a designer it shows unsaved field and widget edits live.
 */

type Props = {

} & IFieldsDisplayWidgetProps<unknown>;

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

    // The nearest container proposal for the label placement (placement > slot > host).
    const { labelProposal } = useFieldPresentation();

    // Defensive guard (after all hooks have run): a parent renderer can hand
    // down an incomplete field descriptor — `FieldMultipleDefault` passes
    // `field.items` straight through, which during a shallow populate or a
    // mid-fetch tick can be `undefined` or a bare hid string. Accessing
    // `field.fieldType` then crashes the widget lookup below, the
    // subtree errors, React retries → cascade of identical errors.
    if (!field || typeof field !== 'object' || !field.fieldType) {
        return null;
    }

    // The widget type the configuration names wins over the field type's default, on a list too.
    const widgetTypeHid = configuration?._hid ? getHid((configuration as IFieldWidget).widgetType) : undefined;
    const DisplayWidgetComponent = displayWidgetFor(field, widgetTypeHid);

    // Label placement of this field: instance setting > widget type default (static on the component,
    // absent = inherit) > container proposal > DEFAULT_LABEL_PLACEMENT.
    const instancePlacement = typeof configuration === "object" && configuration
        ? toLabelPlacement((configuration as IFieldWidget).configuration?.labelPlacement)
        : undefined;
    const labelPlacement = resolveLabelPlacement({ instance: instancePlacement, type: DisplayWidgetComponent.labelPlacement, proposal: labelProposal });

    // The sub-fields of a document or block follow the container's proposal (a page with left
    // labels shows them left too); every other widget resets the proposal for its subtree.
    return (
        <FieldPresentationScope labelPlacement={labelPlacement} keepLabelProposal={!!DisplayWidgetComponent.rendersDocument}>
            <DisplayWidgetComponent
                {...props}
                field={field}
                widget={configuration}
            />
        </FieldPresentationScope>
    );


}