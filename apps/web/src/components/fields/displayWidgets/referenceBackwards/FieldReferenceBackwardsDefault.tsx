import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget, IValues, IFieldReference } from 'herp-types';
import { Skeleton, Text } from 'herp-ui';
import { useEffect, useMemo, useState } from 'react';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useContentById, { isNotFoundError } from '../../../../utils/useContentById';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { derivePopulatePaths } from '../../../../utils/referenceTemplate';
import { useReferenceLabeller, widgetLabelTemplate } from '../../../../utils/useReferenceLabel';

/**
 * @file Default display widget of a backwards-reference field: the referencing document's label, from
 * the populated value or a fetch of the document. The label is the widget's label override
 * (`labelTemplate`), else the record's own label (`_label`).
 */

interface IFieldReferenceBackwardsDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    /** Label override with pills of the referencing record; empty shows the record's own label. */
    template?: string;
}

function FieldReferenceBackwardsDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceBackwardsDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [reference, setReference] = useState<IValues | undefined>(typeof value === 'string' ? undefined : value);
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    // The widget's label override: its reference chains decide what has to be
    // populated for the nested paths to resolve. Without it the record brings
    // its own label (`_label`).
    const template = widgetLabelTemplate(widget);
    const populate = useMemo(() => derivePopulatePaths(template), [template]);
    const labelOf = useReferenceLabeller(template);
    const { data: content, error: contentError } = useContentById(
        value && typeof value === 'string' ? getHid(value) : undefined,
        populate.length > 0 ? { populate } : undefined,
        { staleTime: 1000 * 60 * 5 },
    );

    useEffect(() => {
        if (typeof value !== 'string' && value !== reference) setReference(value);
    }, [value, setReference, reference]);

    useEffect(() => {
        if (content && content !== reference) setReference(content);
    }, [content, setReference, reference]);

    const referenceLabel = useMemo(() => labelOf(reference), [reference, labelOf]);

    const hasValue = !!value && !!referenceLabel;

    // The stored reference points to a record that no longer exists (404):
    // say so in place instead of showing the loading skeleton forever.
    if (value && !reference && isNotFoundError(contentError)) {
        return <Text variant={effectiveVariant} color="warning"><T>The referenced record no longer exists.</T></Text>;
    }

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
                <Text variant={effectiveVariant} component="span">
                    {String(referenceLabel)}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceBackwardsDefault;
