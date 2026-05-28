import type { DisplayLabelMode, IFieldBoolean, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import * as Colors from '@mui/material/colors';
import Icon from '../../../../ui/Icon';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldBooleanDefaultDisplayConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    trueString?: string;
    falseString?: string;
    trueIcon?: string;
    falseIcon?: string;
    trueColor?: string;
    falseColor?: string;
}

const muiColors = Colors as { [key: string]: { [key: string | number]: string } };

/** Resolve a color config value (hex, palette role, or MUI color name) to a
 *  concrete hex. Returns undefined when unset so the indicator stays neutral. */
function resolveColorToHex(
    color: string | undefined,
    palette: { primary: { main: string }; secondary: { main: string } },
): string | undefined {
    if (!color) return undefined;
    if (color.startsWith('#')) return color;
    switch (color) {
        case 'primary': return palette.primary.main;
        case 'secondary': return palette.secondary.main;
        default: return muiColors[color]?.[500];
    }
}

function FieldBooleanDefault(props: IFieldsDisplayWidgetProps<boolean, IFieldBoolean, IFieldWidget<IFieldBooleanDefaultDisplayConfiguration>>) {
    const { value, field, display, widget } = props;
    const theme = useTheme();
    const config = widget?.configuration;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = value !== undefined && value !== null;

    const truthy = value === true;
    const text = truthy ? config?.trueString : config?.falseString;
    const icon = truthy ? config?.trueIcon : config?.falseIcon;
    const color = truthy ? config?.trueColor : config?.falseColor;

    // Icon shows when explicitly configured, or as a generic fallback when
    // neither text nor icon is set for this state. Color tints only when set.
    const fallbackIcon = truthy ? 'check_circle' : 'cancel';
    const iconToShow = icon || (!text ? fallbackIcon : undefined);
    const tint = resolveColorToHex(color, theme.palette);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldBooleanDefault" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Box
                    component="span"
                    sx={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 0.5,
                        verticalAlign: 'middle',
                        ...(tint ? { color: tint } : {}),
                    }}
                >
                    {iconToShow && <Icon>{iconToShow}</Icon>}
                    {text && <span>{text}</span>}
                </Box>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldBooleanDefault;
