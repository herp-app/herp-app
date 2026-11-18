import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment, IconButton, Tooltip, Box } from '@mui/material';
import { Modal } from '../../../../app/modal/Modal';
import ClearIcon from '@mui/icons-material/Clear';
import CheckIcon from '@mui/icons-material/Check';
import React, { useState, useMemo, useCallback } from 'react';
import { HexColorPicker } from 'react-colorful';
import { isColorValue } from 'herp-types/utils';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import HtmlComment from '../../../../utils/HtmlComment';
import { getHid } from '../../../../utils/helper';
import { chipColorOf, cssColorOf } from '../../../../utils/colorValue';

/**
 * @file Input widget of a string field holding a color: a picker with the ten herp-ui colours as
 * presets (in their token colours) and a free hex. A preset writes its key, a hex is only written
 * when it is a colour (`isColorValue`). A stored older MUI name shows as the herp-ui colour it became.
 */

interface IFieldStringColorConfiguration extends IValues {
    hideLabel?: boolean;
}

/** The ten herp-ui colours the picker offers, with the names the designers gave them. */
const COLOR_PRESETS: Array<{ name: string; key: string }> = [
    { name: "Blue", key: "primary" },
    { name: "Purple", key: "secondary" },
    { name: "Indigo", key: "indigo" },
    { name: "Teal", key: "teal" },
    { name: "Green", key: "green" },
    { name: "Orange", key: "amber" },
    { name: "Red", key: "red" },
    { name: "Pink", key: "pink" },
    { name: "Brown", key: "brown" },
    { name: "Grey", key: "grey" },
];

/** True for a hex the picker may write. */
function isHexColor(value: string): boolean {
    return value.startsWith('#') && isColorValue(value);
}

/** The hex of a colour as the theme shows it now (a token colour read from the page), or '' when unknown. */
function hexOf(css: string | undefined): string {
    if (!css) return '';
    if (isHexColor(css)) return css;
    const property = /^var\((--[^)]+)\)$/.exec(css)?.[1];
    const hex = property ? getComputedStyle(document.documentElement).getPropertyValue(property).trim() : '';
    return isHexColor(hex) ? hex : '';
}

function FieldStringColor(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringColorConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, overrides, widget, formConfiguration } = props;
    const path = props.path ?? [];
    const overrideProps = getOverrides("TextField", overrides, path);

    const [open, setOpen] = useState(false);
    const [hexInput, setHexInput] = useState('');

    // The stored colour in its current form (an older MUI name as its herp-ui colour), and its CSS colour.
    const selectedKey = useMemo(() => chipColorOf(value), [value]);
    const resolvedColor = useMemo(() => cssColorOf(value), [value]);

    const handleOpen = useCallback(() => {
        setHexInput(hexOf(resolvedColor));
        setOpen(true);
    }, [resolvedColor]);

    const handleSelect = useCallback((colorValue: string) => {
        onChange(colorValue, path);
        onBlur(colorValue);
        setOpen(false);
    }, [onChange, onBlur, path]);

    const handleHexPickerChange = useCallback((hex: string) => {
        setHexInput(hex);
    }, []);

    const handleHexInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setHexInput(val);
    }, []);

    const handleHexConfirm = useCallback(() => {
        if (isHexColor(hexInput)) {
            handleSelect(hexInput);
        }
    }, [hexInput, handleSelect]);

    const handleClear = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        onChange(null, path);
        onBlur(null);
    }, [onChange, onBlur, path]);

    // Modal "Apply": commit the currently picked hex (the gradient picker only
    // stages `hexInput`; presets commit immediately via handleSelect), then close.
    const handleApply = useCallback(() => {
        if (isHexColor(hexInput)) {
            onChange(hexInput, path);
            onBlur(hexInput);
        }
        setOpen(false);
    }, [hexInput, onChange, onBlur, path]);

    const displayValue = value ?? "";

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldStringColor" />
        <TextField
            id={getHid(field._hid)}
            label={widget?.configuration?.hideLabel ? null : t(field.label)}
            required={!field.optional}
            disabled={isFieldInputDisabled(field, formConfiguration)}
            error={!!(errorShow && error)}
            helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
            margin="normal"
            style={{ width: "100%" }}
            value={displayValue}
            onClick={handleOpen}
            onFocus={onFocus}
            InputProps={{
                readOnly: true,
                startAdornment: resolvedColor ? (
                    <InputAdornment position="start">
                        <Box
                            sx={{
                                width: 24,
                                height: 24,
                                borderRadius: '50%',
                                bgcolor: resolvedColor,
                                border: '1px solid',
                                borderColor: 'divider',
                                flexShrink: 0,
                            }}
                        />
                    </InputAdornment>
                ) : undefined,
                endAdornment: (
                    <React.Fragment>
                        {value && (
                            <InputAdornment position="end">
                                <IconButton size="small" onClick={handleClear}>
                                    <ClearIcon fontSize="small" />
                                </IconButton>
                            </InputAdornment>
                        )}
                        <InputAdornment position="end">
                            <FieldFocusingUsers focusing={focusingUsers} />
                        </InputAdornment>
                    </React.Fragment>
                ),
                sx: { cursor: 'pointer' },
            }}
            {...(overrideProps ?? {})}
        />

        <Modal
            open={open}
            label={t("Select Color")}
            size="xs"
            onApply={handleApply}
            onClose={() => setOpen(false)}
        >
            <Box sx={{ p: 2 }}>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
                    <Box sx={{
                        '.react-colorful': { width: '100%' },
                    }}>
                        <HexColorPicker color={isHexColor(hexInput) ? hexInput : '#000000'} onChange={handleHexPickerChange} />
                    </Box>

                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                        <TextField
                            size="small"
                            fullWidth
                            value={hexInput}
                            onChange={handleHexInputChange}
                            placeholder="#000000"
                            label={t("Hex Color")}
                        />
                        <Box
                            sx={{
                                width: 40,
                                height: 40,
                                borderRadius: 1,
                                bgcolor: isHexColor(hexInput) ? hexInput : 'transparent',
                                border: '1px solid',
                                borderColor: 'divider',
                                flexShrink: 0,
                            }}
                        />
                        <IconButton
                            onClick={handleHexConfirm}
                            disabled={!isHexColor(hexInput)}
                            color="primary"
                            aria-label={t("Use this hex color")}
                        >
                            <CheckIcon />
                        </IconButton>
                    </Box>

                    <Box>
                        <Box sx={{ mb: 1, fontWeight: 'bold', fontSize: '0.875rem' }}>
                            {t("Presets")}
                        </Box>
                        <Box
                            sx={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fill, minmax(36px, 1fr))',
                                gap: 0.5,
                            }}
                        >
                            {COLOR_PRESETS.map(({ name, key }) => {
                                const presetColor = cssColorOf(key);
                                const isSelected = selectedKey === key;
                                return (
                                    <Tooltip key={key} title={t(name)} arrow>
                                        <IconButton
                                            onClick={() => handleSelect(key)}
                                            aria-label={t(name)}
                                            aria-pressed={isSelected}
                                            sx={{
                                                width: 36,
                                                height: 36,
                                                borderRadius: '50%',
                                                bgcolor: presetColor,
                                                border: isSelected ? '2px solid' : '1px solid',
                                                borderColor: isSelected ? 'primary.main' : 'divider',
                                                '&:hover': { opacity: 0.8, bgcolor: presetColor },
                                                p: 0,
                                            }}
                                        >
                                            {isSelected && <CheckIcon sx={{ color: `var(--herp-color-accent-${key}-onFill)`, fontSize: 16 }} />}
                                        </IconButton>
                                    </Tooltip>
                                );
                            })}
                        </Box>
                    </Box>
                </Box>
            </Box>
        </Modal>
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldStringColor;
