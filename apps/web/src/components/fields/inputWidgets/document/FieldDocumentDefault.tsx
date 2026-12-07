import type { IFieldDocument, IFieldsInputWidgetProps, IFieldWidget, ILayout, ILayoutSlotMapping, ISchema, IValues, LayoutField } from 'herp-types';
import { InputAdornment } from '@mui/material';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import { useMemo } from 'react';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import { useResolvedLayout } from '../../../../sections/admin/designer/_shared/field/useResolved';
import FieldFrame from '../../FieldFrame';
import { getHid } from '../../../../utils/helper';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default input widget of a document field: its sub-fields in a card, or in a group with a
 * heading when the card is disabled, optionally laid out by a configured layout.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

interface IFieldDocumentDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    disableCard?: boolean;
    layout?: {
        layout: string;
        slots: Array<ILayoutSlotMapping>;
    };
}

type Props = IFieldsInputWidgetProps<{[key: string]: unknown}, IFieldDocument, IFieldWidget<IFieldDocumentDefaultConfiguration>>;


export default function FieldDocumentDefault (props: Props) {
    const { field, path, overrides, widget } = props;

    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    // Resolve the layout reference — may be a string HID or an already-populated object
    const wLayout = widget?.configuration?.layout;
    const layoutRef = wLayout?.layout;
    const layoutHid = getHid(layoutRef) || undefined;
    // First consult the designer's change-set / saved-snapshot for the
    // layout — newly forked custom layouts live there under a tempHid that
    // can't be fetched from the backend yet. Falls back to the API fetch
    // for real (saved) hids when no scoped entry exists.
    const scopedLayout = useResolvedLayout(layoutHid);
    const fetchNeeded = !!layoutHid && !scopedLayout && !layoutHid.startsWith('__tmp_');
    const { data: fetchedLayout } = useConfiguration<ILayout>(
        fetchNeeded ? `/layouts/${layoutHid}` : undefined,
    );

    // Build widget-level layout configuration (if any)
    const widgetLayout = useMemo((): LayoutField | undefined => {
        if (!wLayout?.slots) return undefined;
        const layoutObj = typeof layoutRef === 'object' && layoutRef !== null
            ? layoutRef as ILayout
            : scopedLayout ?? fetchedLayout ?? undefined;
        if (!layoutObj?.root) return undefined;
        // The whole slot mappings: their per-placement overrides (label placement, visibility,
        // widget) apply as in every other layout.
        return [{ layout: layoutObj, slots: wLayout.slots }];
    }, [wLayout, layoutRef, scopedLayout, fetchedLayout]);

    // The same frame the host draws around app-provided widgets: a card, or a group with a heading
    // (no visible frame) when the card is disabled.
    return <FieldFrame
        mode={widget?.configuration?.disableCard ? "fieldset" : "card"}
        variant="group"
        label={widget?.configuration?.hideLabel ? undefined : field.label}
        description={field.description}
    >
        <HtmlComment text="Input Widget: FieldDocumentDefault" />
        <FieldsLayer
            schema={field.fields as ISchema}
            layoutElementId={field._hid}
            widgetLayout={widgetLayout}
            path={path}
            overrides={overrides}
        />
    </FieldFrame>
}