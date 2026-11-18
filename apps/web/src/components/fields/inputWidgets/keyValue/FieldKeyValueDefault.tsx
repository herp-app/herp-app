import type { FieldPath, IField, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import type { IFieldKeyValue } from 'herp-types';
import { Button, FormGroup, FormHelperText, Grid, IconButton, TextField } from '@mui/material';
import OutlinedFieldset from "../../../forms/fieldsLayer/OutlinedFieldset";

import red from '@mui/material/colors/red';
import RemoveIcon from '@mui/icons-material/Remove';
import AddIcon from '@mui/icons-material/Add';
import T, { useT } from '../../../translation/Translation';
import { useCallback, useMemo, useState } from 'react';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import HtmlComment from '../../../../utils/HtmlComment';
import { capitalizeFirstLetter, getHid } from '../../../../utils/helper';
import fieldInputWidgets from '../index';

/**
 * @file Default input widget of a key-value field: editable key/value rows.
 */

type KeyValueMap = { [key: string]: unknown };

interface IFieldKeyValueDefaultConfiguration extends IValues {
    hideLabel?: boolean;
}

/**
 * Internal representation of a key-value entry.
 * We maintain an array of pairs so we can support duplicate-key editing
 * and preserve insertion order.
 */
type KVEntry = { key: string; value: unknown };

function objectToEntries(obj: KeyValueMap | null | undefined): KVEntry[] {
    if (!obj || typeof obj !== 'object') return [];
    return Object.entries(obj).map(([key, value]) => ({ key, value }));
}

function entriesToObject(entries: KVEntry[]): KeyValueMap {
    const result: KeyValueMap = {};
    for (const entry of entries) {
        if (entry.key !== '') {
            result[entry.key] = entry.value;
        }
    }
    return result;
}

function FieldKeyValueDefault(
    props: IFieldsInputWidgetProps<KeyValueMap, IFieldKeyValue, IFieldWidget<IFieldKeyValueDefaultConfiguration>>,
) {
    const t = useT();
    const { field, path, value, error, errorShow, overrides, widget, onChange, formConfiguration } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const items = (typeof field.items === 'string' ? undefined : field.items) as IField | undefined;
    const overrideProps = getOverrides('TextField', overrides, path);

    // Local state so we can hold entries with empty keys (not yet committed to value)
    const [entries, setEntries] = useState<KVEntry[]>(() => objectToEntries(value));

    const emitChange = useCallback(
        (updated: KVEntry[]) => {
            setEntries(updated);
            const obj = entriesToObject(updated);
            onChange(Object.keys(obj).length > 0 ? obj : null, path);
        },
        [onChange, path],
    );

    const addEntry = useCallback(() => {
        setEntries((prev) => [...prev, { key: '', value: null }]);
    }, []);

    const removeEntry = useCallback(
        (index: number) => {
            emitChange(entries.filter((_, i) => i !== index));
        },
        [entries, emitChange],
    );

    const updateKey = useCallback(
        (index: number, newKey: string) => {
            emitChange(entries.map((entry, i) => (i === index ? { ...entry, key: newKey } : entry)));
        },
        [entries, emitChange],
    );

    const updateValue = useCallback(
        (index: number, newValue: unknown) => {
            emitChange(entries.map((entry, i) => (i === index ? { ...entry, value: newValue } : entry)));
        },
        [entries, emitChange],
    );

    const isAddable = (): boolean => {
        if (field?.options?.max && field.options.max === entries.length) {
            return false;
        }
        return true;
    };

    const isItemRemovable = (index: number): boolean => {
        if (field?.options?.min && index < field.options.min) {
            return false;
        }
        return true;
    };

    // Resolve the value widget component based on the items field type
    const ValueWidgetComponent = useMemo(() => {
        if (!items || !items.fieldType) return fieldInputWidgets.FieldDefaultDefault;

        const fieldType = capitalizeFirstLetter(items.fieldType);
        const key = `Field${fieldType}Default`;
        if (fieldInputWidgets.hasOwnProperty(key)) {
            return fieldInputWidgets[key];
        }

        return fieldInputWidgets.FieldDefaultDefault;
    }, [items]);

    return (
        <>
            <HtmlComment text="Input Widget: FieldKeyValueDefault" />
            <OutlinedFieldset variant="group"
                id={getHid(field._hid) || undefined}
                error={errorShow && error ? true : false}
                required={!field.optional}
                label={!widget?.configuration?.hideLabel
                    ? (overrideProps && overrideProps.hasOwnProperty('label') ? overrideProps.label : <T>{field.label}</T>)
                    : undefined}
            >
                <FormGroup aria-label="position">
                    {entries.map((entry, index) => (
                        <Grid
                            container
                            key={index}
                            spacing={1}
                            sx={{
                                position: 'relative',
                                '&:hover > .MuiGrid-item > .remove-btn': {
                                    opacity: 1,
                                    transition: 'opacity 300ms ease-in',
                                },
                            }}
                        >
                            <Grid item xs={4}>
                                <TextField
                                    label={t('Key')}
                                    value={entry.key}
                                    disabled={disabled}
                                    onChange={(e) => updateKey(index, e.target.value)}
                                    margin="normal"
                                    size="small"
                                    fullWidth
                                />
                            </Grid>
                            <Grid item xs={7}>
                                {items ? (
                                    <ValueWidgetComponent
                                        id={`${field._hid}-value-${index}`}
                                        field={{
                                            ...items,
                                            // A read-only map hands its values read-only to their widget.
                                            ...(disabled ? { options: { ...(items.options ?? {}), disabled: true } } : {}),
                                            label: 'Value',
                                            _hid: `${field._hid}-value-${index}`,
                                        }}
                                        value={entry.value}
                                        initialValue={null}
                                        path={[...path, entry.key]}
                                        onChange={(val: unknown) => updateValue(index, val)}
                                        onBlur={() => {}}
                                        onFocus={() => {}}
                                        widget={items.defaultInputWidget}
                                        formConfiguration={props.formConfiguration}
                                    />
                                ) : (
                                    <TextField
                                        label={t('Value')}
                                        value={entry.value ?? ''}
                                        disabled={disabled}
                                        onChange={(e) => updateValue(index, e.target.value || null)}
                                        margin="normal"
                                        size="small"
                                        fullWidth
                                    />
                                )}
                            </Grid>
                            <Grid item xs={1} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                {!disabled && isItemRemovable(index) && (
                                    <IconButton
                                        className="remove-btn"
                                        data-testid="button-remove"
                                        aria-label="Remove"
                                        onClick={() => removeEntry(index)}
                                        sx={{
                                            fontSize: 2,
                                            width: '25px',
                                            height: '25px',
                                            minHeight: '25px',
                                            minWidth: '25px',
                                            backgroundColor: red[700],
                                            color: '#fff',
                                            opacity: 0,
                                            transition: 'opacity 300ms ease-out',
                                        }}
                                    >
                                        <RemoveIcon />
                                    </IconButton>
                                )}
                            </Grid>
                        </Grid>
                    ))}
                    {!disabled && isAddable() && (
                        <Button variant="outlined" startIcon={<AddIcon />} onClick={addEntry} sx={{ mt: 1 }}>
                            <T>Add entry</T>
                        </Button>
                    )}
                    {field.description && (
                        <FormHelperText>
                            <T>{field.description}</T>
                        </FormHelperText>
                    )}
                    {errorShow && (
                        <FormHelperText>
                            {error
                                ? t(error, {
                                      $min: field?.options?.min ? field.options.min : field.optional ? 0 : 1,
                                      $max: field?.options?.max ? field.options.max : 9999999999,
                                  })
                                : ''}
                        </FormHelperText>
                    )}
                    {field?.options?.max && (
                        <FormHelperText>
                            {entries.length === field.options.max && (
                                <T replace={{ $max: field.options.max }}>You reached the maximum of $max entries</T>
                            )}
                            {entries.length < field.options.max && (
                                <T replace={{ $num: entries.length, $max: field.options.max }}>
                                    $num of $max entries
                                </T>
                            )}
                        </FormHelperText>
                    )}
                </FormGroup>
            </OutlinedFieldset>
        </>
    );
}

// Per-entry value widgets (FieldUnknownDefault/FieldStringDefault for
// `unknown` items) render their own DataInput. A map-level DataInput would
// feed the whole object into the string editor, and fieldCompare has no
// `keyValue` case, so every context pill would be rejected — skip
// Field.tsx's DataInputWrapper.
FieldKeyValueDefault.hasDataInput = true;

export default FieldKeyValueDefault;
