import type { IFieldsInputWidgetProps } from 'herp-types';
import { InputAdornment, TextField } from '@mui/material';
import React, { useState } from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import HtmlComment from '../../../../utils/HtmlComment';
import DataInput from '../../dataInputField/DataInput';
import { isFieldInputDisabled } from '../../FieldUtils';

/** Render an `unknown` value as editable text. */
function toText(value: unknown, pretty: boolean): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    try {
        return JSON.stringify(value, null, pretty ? 2 : undefined) ?? '';
    } catch {
        return String(value);
    }
}

/** Parse the edited text back: valid JSON becomes the parsed value
 *  (object/array/number/boolean/string), anything else stays a raw string. */
function parseText(text: string): unknown {
    if (text.trim() === '') return null;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

/**
 * Default input widget for `unknown` fields — values with no declared shape
 * (If/Switch mingo conditions, freeform node inputs, workflow vars). A
 * multiline JSON/text editor: valid JSON is emitted as the parsed value,
 * everything else as a plain string. With `allowDataInput` it renders a
 * DataInput instead (like FieldStringDefault) so expression strings with
 * context pills stay authorable.
 */
function FieldUnknownDefault(props: IFieldsInputWidgetProps<unknown>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, formConfiguration } = props;
    const path = props.path ? props.path : [];

    // Keep the raw text locally while editing so intermediate invalid JSON
    // does not reformat under the cursor; cleared on blur so external
    // updates (undo/redo) show through again.
    const [draft, setDraft] = useState<string | null>(null);

    const allowDataInput = formConfiguration?.allowDataInput;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const helperText = errorShow && error
        ? t(error)
        : field.description
            ? t(field.description)
            : t('Text or JSON value');

    const focusingAdornment = (
        <InputAdornment position="end">
            <FieldFocusingUsers focusing={focusingUsers} />
        </InputAdornment>
    );

    if (allowDataInput) {
        return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <HtmlComment text="Input Widget: FieldUnknownDefault (DataInput)" />
            <DataInput
                onChange={(val) => onChange(parseText(val), path)}
                value={toText(value, false)}
                acceptData={field}
                label={t(field.label)}
                helperText={helperText}
                expressions={field.expressions}
                error={errorShow && !!error}
                required={!field.optional}
                disabled={disabled}
                scope={formConfiguration?.dataInputScope}
                endAdornment={focusingAdornment}
            />
        </FieldEditedUsersDefaultWrapper>;
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldUnknownDefault" />
        <TextField
            id={String(field._hid)}
            label={t(field.label)}
            required={!field.optional}
            disabled={disabled}
            error={errorShow && !!error}
            helperText={helperText}
            margin="normal"
            multiline
            minRows={1}
            maxRows={12}
            style={{ width: '100%' }}
            value={draft ?? toText(value, true)}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setDraft(e.target.value);
                onChange(parseText(e.target.value), path);
            }}
            onFocus={onFocus}
            onBlur={(e: React.FocusEvent<HTMLInputElement>) => {
                setDraft(null);
                onBlur(e.target.value);
            }}
            InputProps={{ endAdornment: focusingAdornment }}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// The widget renders its own DataInput branch — skip Field.tsx's
// DataInputWrapper (same pattern as FieldStringDefault).
FieldUnknownDefault.hasDataInput = true;

export default FieldUnknownDefault;
