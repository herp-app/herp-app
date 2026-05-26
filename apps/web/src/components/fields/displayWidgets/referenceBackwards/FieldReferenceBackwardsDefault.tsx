import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget, IValues, IFieldReference } from 'herp-types';
import { Typography, Skeleton } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { getHid, getLabel } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useContentById from '../../../../utils/useContentById';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldReferenceBackwardsDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    labelField?: string;
    variant?: FieldDisplayVariant;
}

function FieldReferenceBackwardsDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceBackwardsDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [reference, setReference] = useState<IValues | undefined>(typeof value === 'string' ? undefined : value);
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const { data: content } = useContentById(
        value && typeof value === 'string' ? getHid(value) : undefined,
        undefined,
        { staleTime: 1000 * 60 * 5 },
    );

    useEffect(() => {
        if (typeof value !== 'string' && value !== reference) setReference(value);
    }, [value, setReference, reference]);

    useEffect(() => {
        if (content && content !== reference) setReference(content);
    }, [content, setReference, reference]);

    const referenceLabel = useMemo(() => {
        if (!reference) return '';
        return getLabel(reference, widget?.configuration?.labelField);
    }, [reference, widget?.configuration?.labelField]);

    const hasValue = !!value && !!referenceLabel;

    if (value && !reference) {
        return <Skeleton variant="circular" width={40} height={40} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceBackwardsDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Typography variant={effectiveVariant} component="span">
                    {String(referenceLabel)}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceBackwardsDefault;
