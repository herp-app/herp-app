import type { DisplayLabelMode, IFieldBoolean, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import type { CSSProperties } from 'react';
import { Icon, resolveAccentColor } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { useT } from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import styles from './FieldBooleanDefault.module.css';

/**
 * @file Default display widget of a boolean field: the configured text and / or icon per state in the
 * configured colour; without either, the word "Yes" / "No" as the board shows it in read mode (the
 * input is a switch with the same word).
 */

interface IFieldBooleanDefaultDisplayConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    trueString?: string;
    falseString?: string;
    trueIcon?: string;
    falseIcon?: string;
    trueColor?: string;
    falseColor?: string;
}

/** A colour setting as CSS: the fill of its accent (palette roles and MUI names map onto accents), else the value (hex). */
function colorValue(color: string | undefined): string | undefined {
    if (!color) return undefined;
    const accent = resolveAccentColor(color);
    return accent ? `var(--herp-color-accent-${accent}-fill)` : color;
}

function FieldBooleanDefault(props: IFieldsDisplayWidgetProps<boolean, IFieldBoolean, IFieldWidget<IFieldBooleanDefaultDisplayConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
    const config = widget?.configuration;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = value !== undefined && value !== null;

    const truthy = value === true;
    const text = truthy ? config?.trueString : config?.falseString;
    const icon = truthy ? config?.trueIcon : config?.falseIcon;
    const color = truthy ? config?.trueColor : config?.falseColor;

    // Configured text / icon win; with neither, the word of the state.
    const word = !text && !icon ? (truthy ? t('Yes') : t('No')) : undefined;
    const tint = colorValue(color);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldBooleanDefault" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <span className={styles.value} style={tint ? { '--boolean-color': tint } as CSSProperties : undefined} data-tinted={tint ? '' : undefined}>
                    {icon && <Icon name={icon} size="md" />}
                    {text && <span>{text}</span>}
                    {word && <span>{word}</span>}
                </span>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldBooleanDefault;
