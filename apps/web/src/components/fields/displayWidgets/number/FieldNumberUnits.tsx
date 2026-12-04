import type { Unit } from '../../inputWidgets/number/FieldNumberUnits';
import type { toStringConversion } from '../toStringifiedValue';
import type { DisplayLabelMode, FieldDisplayVariant, IFieldNumber, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import { useAtomValue } from 'jotai';
import { widgetsAtom } from '../../../../app/AppContext';
import HtmlComment from '../../../../utils/HtmlComment';
import { t } from '../../../translation/Translation';
import { evaluate } from 'mathjs';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Display widget of a number field with units: the value converted into the selected
 * unit (with prefix and suffix), in the herp-ui text style of the configured variant; also exports the
 * string conversion `toStringUnits`.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

interface IFieldNumberUnitsConfiguration extends IValues {
    default: string;
    units: Array<Unit>;
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

const toStringUnits: toStringConversion = (value, field, {widgets}) => {
    const widget = field.defaultDisplayWidget as IFieldWidget<IFieldNumberUnitsConfiguration> | undefined;
    const decimalSeparator = t("decimalSeparator") !== "decimalSeparator" ?  t("decimalSeparator") : ".";
    const inputWidgetUnitHid = "FieldWidget.621cf90d04fe3f2f4a9f1d3b"; // hardcoded to lookup if this widget has custom settings in AppState to use the selection to choose the correct
    const defaultDecimalPlaces = 4;

    if (!widget) {
        return String(value);
    }

    let selectedUnit: Unit = {
        label: widget?.configuration ? widget.configuration.default.toString() : "",
        fromDefault: "x",
        toDefault: "x",
    };

    if (widgets && widgets[inputWidgetUnitHid] && widgets[inputWidgetUnitHid] !== selectedUnit) {
        selectedUnit = (widgets[inputWidgetUnitHid] as Unit);
    }

    let fieldValue = (value === null || value === undefined) ? "" : String(value).replace(".", decimalSeparator);
    const decimalPlaces = selectedUnit.decimalPlaces ? selectedUnit.decimalPlaces : defaultDecimalPlaces;
    let newValue = value ? Math.round(evaluate(selectedUnit.fromDefault, {x: value}) * Math.pow(10, decimalPlaces)) / Math.pow(10, decimalPlaces) : null;
    if (newValue && newValue !== Number(fieldValue.replace(decimalSeparator, "."))) {
        fieldValue = newValue.toString().replace(".", decimalSeparator);
    }

    return fieldValue + selectedUnit.label;
}

function FieldNumberUnits(props: IFieldsDisplayWidgetProps<string, IFieldNumber, IFieldWidget<IFieldNumberUnitsConfiguration>>) {
    const { value, field, display, widget } = props;
    const { prefix, suffix } = useFieldAffixes(field);
    const widgets = useAtomValue(widgetsAtom);

    const variant = widget?.configuration?.variant ?? 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldNumberUnits" />
            <FieldDisplayLabel
                field={field}
                hasValue={value !== undefined && value !== null && value !== ''}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Text variant={effectiveVariant} component="span">
                    {prefix}
                    {value !== undefined && value !== null && value !== '' ? toStringUnits(value, field, { widgets }) : ''}
                    {suffix}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldNumberUnits;
export {
    toStringUnits
};