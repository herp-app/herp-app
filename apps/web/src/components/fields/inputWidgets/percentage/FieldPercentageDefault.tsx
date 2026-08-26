import type { IFieldPercentage, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { InputAdornment, TextField } from '@mui/material';
import { useRef, useState } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';

/** Fraction (stored) → percent (typed), trimmed of binary-float noise. */
function toPercentText(fraction: number, decimalSeparator: string): string {
    return String(parseFloat((fraction * 100).toPrecision(12))).replace(".", decimalSeparator);
}

function FieldPercentageDefault(props: IFieldsInputWidgetProps<number, IFieldPercentage, IFieldWidget<IValues>>) {
    const t = useT();
    const { value, field, onChange, error, errorShow, editedUsers, overrides } = props;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);
    const decimalSeparator = t("decimalSeparator") !== "decimalSeparator" ? t("decimalSeparator") : ".";

    // The user types PERCENT (19); the stored value is the FRACTION (0.19).
    const [percentText, setPercentText] = useState<string>(
        value === undefined || value === null ? "" : toPercentText(value, decimalSeparator),
    );
    const lastEmitted = useRef<number | null>(value ?? null);

    const emit = (nextText: string) => {
        const parsed = nextText.trim() === "" ? null : Number(nextText.replace(decimalSeparator, "."));
        const next = parsed === null || Number.isNaN(parsed)
            ? null
            : parseFloat((parsed / 100).toPrecision(12));
        lastEmitted.current = next;
        onChange(next, path);
    };

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            fullWidth
            label={t(field.label)}
            value={percentText}
            required={field.optional ? false : true}
            error={errorShow && error ? true : false}
            helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
            margin="normal"
            onChange={(e) => {
                setPercentText(e.target.value);
                emit(e.target.value);
            }}
            onBlur={() => { props.onBlur(lastEmitted.current ?? undefined); }}
            onFocus={props.onFocus}
            InputProps={{ endAdornment: <InputAdornment position="end">%</InputAdornment> }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldPercentageDefault;
