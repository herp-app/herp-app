import { Typography } from '@mui/material';
import { useAppState } from '../../../../app/AppContext';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import T, {t} from '../../../translation/Translation';
import { IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { Unit } from '../../inputWidgets/number/FieldNumberUnits';
import { IFieldNumber } from '../../types/IFieldNumber';
import { evaluate } from 'mathjs';
import { toStringConversion } from '../toStringifiedValue';

interface IFieldNumberUnitsConfiguration extends IValues {
    default: string;
    units: Array<Unit>
}

const toStringUnits: toStringConversion = (value, field, {appState}) => {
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

    if (appState.widgets && appState.widgets[inputWidgetUnitHid] && appState.widgets[inputWidgetUnitHid] !== selectedUnit) {
        selectedUnit = (appState.widgets[inputWidgetUnitHid] as Unit);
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
    const appState = useAppState();

    if (!value) {
        return null;
    }
    
    return <div>
        <HtmlComment text="Display Widget: FieldNumberUnits" />
        <Typography >
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><T>{field.label}</T>: </>}

            {field?.options?.prefix && field.options.prefix} 
             {toStringUnits(value, field, {appState})} 

            {field?.options?.suffix && field.options.suffix} 

        </Typography>
    </div>;
}

export default FieldNumberUnits;
export {
    toStringUnits
};