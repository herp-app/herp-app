import type { DisplayLabelMode, IFieldMultiple, IFieldsDisplayWidgetProps, IFieldVocabulary, IFieldWidget, IValues, IVocabularyTerm } from 'herp-types';
import { Box, Chip } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import { contrastText, resolveColorToHex } from '../../../../utils/colorValue';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Display widget "vocabularyTagsDisplay": a list of vocabulary terms as chips in one
 * wrapping row, each filled with the colour of its term when it has one.
 */

interface IConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    size?: 'small' | 'medium';
}

/** The slice of the vocabulary response this display needs. */
interface ITermsResponse {
    terms: Record<string, IVocabularyTerm>;
}

/**
 * Shows the stored term KEYS of a multiple by their labels. A retired term keeps
 * its label and colour, and a key the vocabulary does not know (or a term
 * without a label) shows as the raw key, like FieldVocabularyDefault, so stored
 * records stay readable whatever curation did. The colour belongs to the term,
 * so a term without one gets the default chip.
 */
function FieldMultipleVocabularyTags(props: IFieldsDisplayWidgetProps<Array<string> | undefined, IFieldMultiple, IFieldWidget<IConfiguration>>) {
    const { value, field, display, widget } = props;
    const theme = useTheme();
    const labelMode = resolveDisplayLabel(widget, display);
    const size = widget?.configuration?.size === 'small' ? 'small' : 'medium';

    const keys = Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string' && key !== '') : [];
    const hasValue = keys.length > 0;

    // On a multiple the vocabulary is set on the item field.
    const itemField = typeof field?.items === 'object' ? field.items as IFieldVocabulary : undefined;
    const vocabulary = itemField?.vocabulary;
    const { data } = useConfiguration<ITermsResponse>(
        hasValue && vocabulary ? `/vocabularies/${vocabulary}` : undefined,
    );

    return (
        <div>
            <HtmlComment text="Display Widget: FieldMultipleVocabularyTags" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                    {keys.map((key) => {
                        const term = data?.terms?.[key];
                        const hex = resolveColorToHex(term?.color, theme.palette);
                        return (
                            <Chip
                                key={key}
                                size={size}
                                label={term?.label ?? key}
                                sx={hex ? { bgcolor: hex, color: contrastText(hex) } : undefined}
                            />
                        );
                    })}
                </Box>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMultipleVocabularyTags;
