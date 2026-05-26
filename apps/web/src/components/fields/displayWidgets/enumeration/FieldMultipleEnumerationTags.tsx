import type { DisplayLabelMode, IFieldEnumeration, IFieldMultiple, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Chip, useTheme } from '@mui/material';
import { Box } from '@mui/system';
import { isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldEnumerationTagsWidgetConfiguration extends IValues {
    colors: { [key: string]: string };
    displayLabel?: DisplayLabelMode;
}

type Option = {
    key: string;
    label: string;
}

function FieldMultipleEnumerationTags(props: IFieldsDisplayWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IFieldEnumerationTagsWidgetConfiguration>>) {
    const { value, field, display, widget: configuration } = props;
    const itemField = field.items as IFieldEnumeration;
    const theme = useTheme();
    const labelMode = resolveDisplayLabel(configuration, display);

    const options: Array<Option> = Object.entries(itemField.items).map(([key, label]) => ({ key, label }));

    if (!Array.isArray(value) && !isOfType<IFieldMultiple>(field, 'items')) {
        return null;
    }

    const items = Array.isArray(value) ? value : [];
    const hasValue = items.length > 0;

    const getChipBg = (option: Option): string => {
        const found: [string, string] | undefined = configuration?.configuration?.colors
            ? Object.entries(configuration.configuration.colors).find(([optionKey]) => optionKey === option.key)
            : undefined;
        return found ? found[1] : '';
    };

    return (
        <div>
            <HtmlComment text="Display Widget: FieldMultipleEnumerationTags" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Box>
                    {items.map((val) => {
                        const option = options.find((o) => o.key === val);
                        if (!option) return null;
                        const bgColor = getChipBg(option);
                        return (
                            <Chip
                                key={option.key}
                                label={<T>{option.label}</T>}
                                sx={{
                                    backgroundColor: bgColor,
                                    color: bgColor ? theme.palette.getContrastText(bgColor) : undefined,
                                }}
                            />
                        );
                    })}
                </Box>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMultipleEnumerationTags;
