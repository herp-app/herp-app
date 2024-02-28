import { Chip, Typography, useTheme } from '@mui/material';
import { Box } from '@mui/system';
import { IValues } from '../../../../app/IApp';
import { isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldEnumeration } from '../../types/IFieldEnumeration';
import { IFieldMultiple } from '../../types/IFieldMultiple';

interface IFieldEnumerationTagsWidgetConfiguration extends IValues {
    colors: {[key: string]: string}
    hideLabel?: boolean;
}

type Option = {
    key: string;
    label: string;
}

function FieldMultipleEnumerationTags(props: IFieldsDisplayWidgetProps<Array<string>, IFieldMultiple,  IFieldWidget<IFieldEnumerationTagsWidgetConfiguration>>) {
    const { value, field, display, widget: configuration } = props;
    const itemField = field.items as IFieldEnumeration;
    const theme = useTheme();

    const options: Array<Option> = Object.entries(itemField.items).map(([key, label]) => ({key, label}));
    
    if (!value) {
        return null;
    }

    if (!Array.isArray(value) && !isOfType<IFieldMultiple>(field, "items")) {
        return null;
    }


    const getChipBg = (option: Option): string => {
        const found: [string, string] | undefined = configuration?.configuration.colors ? Object.entries(configuration.configuration.colors).find(([optionKey, color]) => optionKey === option.key) : ["", ""];
        return found ? found[1] : "";
    }

    return <div>
        <HtmlComment text="Display Widget: FieldReferenceDefault " />
        {!(display.hideLabel === true || configuration?.configuration?.hideLabel === true)  && <Typography variant="h6" component="h2">
            <T>{field.label}</T>
        </Typography>}
        <Box>
            {value.map((val, index) => {
                const option = options.find(option => option.key === val);

                if (!option) return null;
                

                const bgColor = getChipBg(option);
                return <Chip
                key={option.key}
                label={<T>{option.label}</T>}
                sx={{
                    backgroundColor: bgColor,
                    color: bgColor ? theme.palette.getContrastText(bgColor) : undefined,
                }}
              />
            })}
        </Box>
    </div>;
}

export default FieldMultipleEnumerationTags;