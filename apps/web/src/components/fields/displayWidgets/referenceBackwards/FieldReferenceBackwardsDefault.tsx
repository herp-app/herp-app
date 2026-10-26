import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget, IValues, IFieldReference } from 'herp-types';
import { Typography, Skeleton } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useContentById, { isNotFoundError } from '../../../../utils/useContentById';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { derivePopulatePaths } from '../../../../utils/referenceTemplate';
import { resolveReferenceLabel, useEntityReferenceLabel } from '../../../../utils/useReferenceLabel';
import { useMergedDataContext } from '../../../../app/dataContext/DataContext';

/**
 * @file Default display widget of a backwards-reference field: the referencing document's label, from
 * the populated value or a fetch of the document.
 */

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
    // This widget has no template of its own, so the referenced entity's
    // `defaultReferenceLabel` is the only one — its reference chains decide
    // what has to be populated for the nested paths to resolve. An empty field
    // labels nothing: no entity read for it.
    const entityTemplate = useEntityReferenceLabel(value ? field.reference.type : undefined);
    const populate = useMemo(() => derivePopulatePaths(entityTemplate), [entityTemplate]);
    const { data: content, error: contentError } = useContentById(
        value && typeof value === 'string' ? getHid(value) : undefined,
        populate.length > 0 ? { populate } : undefined,
        { staleTime: 1000 * 60 * 5 },
    );
    const { data: contextData } = useMergedDataContext();

    useEffect(() => {
        if (typeof value !== 'string' && value !== reference) setReference(value);
    }, [value, setReference, reference]);

    useEffect(() => {
        if (content && content !== reference) setReference(content);
    }, [content, setReference, reference]);

    const referenceLabel = useMemo(
        () => resolveReferenceLabel({
            content: reference,
            labelField: widget?.configuration?.labelField,
            entityTemplate,
            contextData,
        }),
        [reference, widget?.configuration?.labelField, entityTemplate, contextData],
    );

    const hasValue = !!value && !!referenceLabel;

    // The stored reference points to a record that no longer exists (404):
    // say so in place instead of showing the loading skeleton forever.
    if (value && !reference && isNotFoundError(contentError)) {
        return <Typography variant={effectiveVariant} color="warning.main"><T>The referenced record no longer exists.</T></Typography>;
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
                <Typography variant={effectiveVariant} component="span">
                    {String(referenceLabel)}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceBackwardsDefault;
