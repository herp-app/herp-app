import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import * as Colors from '@mui/material/colors';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldStringColorDisplayConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

const muiColors = Colors as { [key: string]: { [key: string | number]: string } };

function resolveColorToHex(color: string | undefined | null, palette: { primary: { main: string }; secondary: { main: string } }): string {
    if (!color) return Colors.grey[400]!;
    if (color.startsWith('#')) return color;
    switch (color) {
        case 'primary': return palette.primary.main;
        case 'secondary': return palette.secondary.main;
        default: return muiColors[color]?.[500] ?? Colors.grey[400]!;
    }
}

function FieldStringColor(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringColorDisplayConfiguration>>) {
    const { value, field, display, widget } = props;
    const theme = useTheme();
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = !!value;

    const resolvedColor = resolveColorToHex(value, theme.palette);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringColor" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && (
                    <Box
                        component="span"
                        sx={{
                            display: 'inline-block',
                            width: 20,
                            height: 20,
                            borderRadius: '50%',
                            bgcolor: resolvedColor,
                            border: '1px solid',
                            borderColor: 'divider',
                            verticalAlign: 'middle',
                        }}
                    />
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldStringColor;
