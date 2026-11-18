import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import type { CSSProperties } from 'react';
import HtmlComment from '../../../../utils/HtmlComment';
import { cssColorOf } from '../../../../utils/colorValue';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import styles from './FieldStringColor.module.css';

/**
 * @file Display widget of a colour string: a round swatch in the colour, through `cssColorOf` (the
 * token colour of a herp-ui colour or semantic name, the value itself for a hex). A value that is no
 * colour leaves the swatch empty.
 */

interface IFieldStringColorDisplayConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldStringColor(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringColorDisplayConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = !!value;
    const swatchColor = cssColorOf(value);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringColor" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && (
                    <span className={styles.swatch} style={swatchColor ? { '--swatch-color': swatchColor } as CSSProperties : undefined} title={value} />
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldStringColor;
