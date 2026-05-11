import type { DisplayLabelMode, IFieldDocument, IFieldsDisplayWidgetProps, IFieldWidget, ILayout, ISchema, IValues, LayoutField } from 'herp-types';
import { Typography } from '@mui/material';
import React, { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { widgetsAtom } from '../../../../app/AppContext';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import T from '../../../translation/Translation';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import toStringifiedValue from '../toStringifiedValue';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldDocumentDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    layout?: {
        layout: string;
        slots: Array<{ slotId: string; element: string }>;
    };
}

function FieldDocumentDefault(props: IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IFieldDocumentDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const widgets = useAtomValue(widgetsAtom);
    const labelMode = resolveDisplayLabel(widget, display);

    const wLayout = widget?.configuration?.layout;
    const layoutRef = wLayout?.layout;
    const layoutHid = typeof layoutRef === 'string' ? layoutRef
        : (typeof layoutRef === 'object' && layoutRef !== null && '_hid' in (layoutRef as any)) ? (layoutRef as any)._hid?.toString()
        : undefined;
    const { data: fetchedLayout } = useConfiguration<ILayout>(layoutHid ? `/layouts/${layoutHid}` : undefined);

    const widgetLayout = useMemo((): LayoutField | undefined => {
        if (!wLayout?.slots) return undefined;
        const layoutObj = typeof layoutRef === 'object' && layoutRef !== null
            ? layoutRef as ILayout
            : fetchedLayout ?? undefined;
        if (!layoutObj?.root) return undefined;
        return [{
            layout: layoutObj,
            slots: wLayout.slots.map((s) => ({ slotId: s.slotId, element: s.element })),
        }];
    }, [wLayout, layoutRef, fetchedLayout]);

    if (typeof value !== 'object' || value === null) {
        return null;
    }
    const hasValue = Object.keys(value).some((k) => !k.startsWith('_'));

    // When a layout is configured, render sub-fields via DisplayFieldsLayer
    if (widgetLayout) {
        return (
            <div>
                <HtmlComment text="Display Widget: FieldDocumentDefault " />
                <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                    <DisplayFieldsLayer
                        schema={field.fields as ISchema}
                        layoutElementId={field._hid}
                        layouts={widgetLayout}
                        values={value}
                        display={display}
                    />
                </FieldDisplayLabel>
            </div>
        );
    }

    // Fallback: render values as a string chain
    const output = Object.entries(value).map(([key, val]) => {
        if (key.startsWith('_')) return undefined;
        const label = field.fields[key] && field.fields[key].label ? field.fields[key].label : key;
        if (typeof val !== 'object') {
            return <React.Fragment key={key}><strong><T>{label}</T></strong>: {toStringifiedValue(val, field.fields[key], { widgets })} </React.Fragment>;
        }
        return undefined;
    }).filter((item) => item);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDocumentDefault " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Typography variant="body1">{output}</Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDocumentDefault;
