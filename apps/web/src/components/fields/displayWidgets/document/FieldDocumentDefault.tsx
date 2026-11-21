import type { DisplayLabelMode, IFieldDocument, IFieldsDisplayWidgetProps, IFieldWidget, ILayout, ILayoutSlotMapping, ISchema, IValues, LayoutField } from 'herp-types';
import { useMemo } from 'react';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { useResolvedLayout } from '../../../../sections/admin/designer/_shared/field/useResolved';
import { getHid } from '../../../../utils/helper';
import { useLayoutSlotState } from '../../../layout/LayoutSlotState';

/**
 * @file Default display widget of a document field: its sub-fields as a Display, optionally laid out
 * by a configured layout. Where the page hides empty fields, the document hides its empty sub-fields
 * too (so no bare labels).
 */

interface IFieldDocumentDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    layout?: {
        layout: string;
        slots: Array<ILayoutSlotMapping>;
    };
}

/**
 * "Subfields in a Display" — always renders the FieldDocument's sub-fields
 * as a Display (each sub-field gets its own display widget, stacked or
 * laid out via the optional `configuration.layout`). The companion
 * `FieldDocumentContent` covers the inline-string-chain rendering; this
 * widget always feels like a Display, with or without a custom layout.
 *
 * Layout resolution: a configured `configuration.layout = { layout, slots }`
 * routes through `DisplayFieldsLayer`. Without one, we still route through
 * `DisplayFieldsLayer` (no `layouts` prop) so the sub-fields stack with
 * their default display widgets — distinct from the string-chain widget.
 */
function FieldDocumentDefault(props: IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IFieldDocumentDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const { hidingEmpty } = useLayoutSlotState();

    const wLayout = widget?.configuration?.layout;
    const layoutRef = wLayout?.layout;
    const layoutHid = getHid(layoutRef) || undefined;
    // See `inputWidgets/document/FieldDocumentDefault` for the rationale —
    // tempHid layouts forked in the designer live in the change-set only,
    // and a runtime `/layouts/<hid>` fetch would 404 for them. Consult the
    // designer scope first; fetch only for real (saved) hids.
    const scopedLayout = useResolvedLayout(layoutHid);
    const fetchNeeded = !!layoutHid && !scopedLayout && !layoutHid.startsWith('__tmp_');
    const { data: fetchedLayout } = useConfiguration<ILayout>(
        fetchNeeded ? `/layouts/${layoutHid}` : undefined,
    );

    const widgetLayout = useMemo((): LayoutField | undefined => {
        if (!wLayout?.slots) return undefined;
        const layoutObj = typeof layoutRef === 'object' && layoutRef !== null
            ? layoutRef as ILayout
            : scopedLayout ?? fetchedLayout ?? undefined;
        if (!layoutObj?.root) return undefined;
        // The whole slot mappings: their per-placement overrides (label placement, visibility,
        // widget, read widget) apply as in every other layout.
        return [{ layout: layoutObj, slots: wLayout.slots }];
    }, [wLayout, layoutRef, scopedLayout, fetchedLayout]);

    if (typeof value !== 'object' || value === null) {
        return null;
    }
    const hasValue = Object.keys(value).some((k) => !k.startsWith('_'));

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDocumentDefault" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <DisplayFieldsLayer
                    schema={field.fields as ISchema}
                    layoutElementId={field._hid}
                    layouts={widgetLayout}
                    values={value}
                    display={display}
                    hideEmptyFields={hidingEmpty}
                />
            </FieldDisplayLabel>
        </div>
    );
}

// Renders the document through a Display layout — not a value that fits a
// single line. See `rendersDocument` in the display-widget registry.
FieldDocumentDefault.rendersDocument = true;
// A whole document does not fit a label column: its label stays on top under a `left` proposal.
FieldDocumentDefault.labelPlacement = 'top' as const;

export default FieldDocumentDefault;
