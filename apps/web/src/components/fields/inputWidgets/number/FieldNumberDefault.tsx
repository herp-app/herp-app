import type { IFieldNumber, IFieldsInputWidgetProps } from 'herp-types';
import { TextField, InputAdornment } from '@mui/material';
import React, { useEffect, useRef, useState } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { evaluateNumberExpression, isPlainNumber } from './numberExpression';
import { getHid } from '../../../../utils/helper';

/**
 * @file Default input widget of a number field.
 */

function FieldNumberDefault(props: IFieldsInputWidgetProps<number, IFieldNumber>) {
    const t = useT();
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const decimalSeparator = t("decimalSeparator") !== "decimalSeparator" ? t("decimalSeparator") : ".";
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);

    // Local text so the user can type an arithmetic expression (e.g. "10*2").
    // Plain numbers commit live; expressions resolve on blur. Kept in sync when
    // the value changes from outside.
    const toText = (v: number | null | undefined) =>
        (v === null || v === undefined) ? "" : v.toString().replace(".", decimalSeparator);
    const [text, setText] = useState<string>(toText(value));
    const lastCommitted = useRef<number | null>((value === null || value === undefined) ? null : value);

    useEffect(() => {
        if (value === lastCommitted.current) return;
        lastCommitted.current = (value === null || value === undefined) ? null : value;
        setText(toText(value));
    }, [value, decimalSeparator]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === "") {
            lastCommitted.current = null;
            onChange(null, path);
        } else if (isPlainNumber(raw, decimalSeparator)) {
            // Commit plain numbers live (keeps live validation / autosave);
            // defer expressions like "10*" until blur so partial input is not committed.
            const result = evaluateNumberExpression(raw, decimalSeparator);
            lastCommitted.current = result;
            onChange(result, path);
        }
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        const result = evaluateNumberExpression(e.target.value, decimalSeparator);
        lastCommitted.current = result;
        // Reflect the resolved number back into the input (so "10*2" becomes "20").
        setText(toText(result));
        onChange(result, path);
        props.onBlur(result);
    };

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }


    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            id={getHid(field._hid)}
            label={t(field.label)}
            type="text"
            disabled={isFieldInputDisabled(field, formConfiguration)}
            required={field.optional ? false : true}
            error={errorShow && error ? true : false}
            helperText={(errorShow && error) ? t(error, {"$min": field?.options?.min ? field.options.min : 0, "$max": field?.options?.max ? field.options.max : 9999999999}) : field.description ? t(field.description) : ""}
            margin="normal"
            style={{width: "100%"}}
            onChange={handleChange}
            onBlur={handleBlur}
            onFocus={onFocus}
            value={text}
            InputProps={{
                ...adornments,
                endAdornment: (
                    <React.Fragment>
                        {adornments.endAdornment}
                        <InputAdornment position="end">
                            <FieldFocusingUsers focusing={focusingUsers} />
                        </InputAdornment>
                    </React.Fragment>
                )
            }}
            inputProps={{
                inputMode: 'text',
                // Browsers compile `pattern` with the `v` flag: `(`, `)`, `/`
                // and `-` must be escaped inside a character class.
                pattern: '[\\-+*\\/\\(\\).,0-9 ]*',
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldNumberDefault;
