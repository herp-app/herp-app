import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import type { CSSProperties } from 'react';
import { resolveAccentColor } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import styles from './FieldStringColor.module.css';

/**
 * @file Display widget of a colour string: a round swatch in the colour — the fill of its accent for
 * a palette role or MUI colour name, the value itself for a hex colour.
 */

interface IFieldStringColorDisplayConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

/** The CSS colour of a colour value: the fill of its accent, else the value itself (hex). */
function colorValue(color: string): string {
    const accent = resolveAccentColor(color);
    return accent ? `var(--herp-color-accent-${accent}-fill)` : color;
}

function FieldStringColor(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringColorDisplayConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = !!value;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringColor" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && (
                    <span className={styles.swatch} style={{ '--swatch-color': colorValue(value) } as CSSProperties} title={value} />
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldStringColor;
