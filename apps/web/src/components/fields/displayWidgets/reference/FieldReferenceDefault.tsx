import type { DisplayLabelMode, FieldDisplayVariant, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography, Skeleton } from '@mui/material';
import { useMemo } from 'react';
import { getHid, getLabel } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldReferenceDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    labelField?: string;
    variant?: FieldDisplayVariant;
}

function FieldReferenceDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    let contentUrl: string | undefined;
    if (field.reference.type.startsWith('Content__') && value) {
        const referenceType = field.reference.type.split('__');
        contentUrl = referenceType[0] === 'Content' && referenceType.length === 3
            ? `/content/${referenceType[1]}/${referenceType[2]}/${getHid(value)}`
            : undefined;
    }
    if (field.reference.type.startsWith('Entity') && value) {
        contentUrl = `/entities/${getHid(value)}`;
    }
    if (field.reference.type.startsWith('Bundle') && value) {
        contentUrl = `/bundles/${getHid(value)}`;
    }

    const { data: content, isLoading } = useConfiguration<IValues>(contentUrl, { staleTime: 1000 * 60 * 5 });

    const referenceLabel = useMemo(() => {
        if (!content) return '';
        return getLabel(content, widget?.configuration?.labelField);
    }, [content, widget?.configuration?.labelField]);

    const hasValue = !!value && !!referenceLabel;

    if (value && isLoading) {
        return <Skeleton variant="circular" width={40} height={40} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceDefault " />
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

export default FieldReferenceDefault;
