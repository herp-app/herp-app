import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldVocabulary, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useConfiguration from '../../../../utils/useConfiguration';

interface IConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

/** The slice of the vocabulary response a display needs. */
interface ITermsResponse {
    terms: Record<string, { label: string; active: boolean }>;
}

/**
 * Resolves the stored term KEY to its readable label. A key the vocabulary no
 * longer knows — or a retired term — still renders as the raw key, so stored
 * records stay readable no matter what curation did in the meantime.
 */
function FieldVocabularyDefault(props: IFieldsDisplayWidgetProps<string | undefined, IFieldVocabulary, IFieldWidget<IConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const { data } = useConfiguration<ITermsResponse>(
        value && field.vocabulary ? `/vocabularies/${field.vocabulary}` : undefined,
    );
    const label = value ? data?.terms?.[value]?.label ?? value : undefined;
    const hasValue = !!value;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldVocabularyDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Typography variant={effectiveVariant} component="span">
                    {label}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldVocabularyDefault;
