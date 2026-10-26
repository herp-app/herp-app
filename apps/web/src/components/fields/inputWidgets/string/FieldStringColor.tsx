import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment, IconButton, Tooltip, Box } from '@mui/material';
import { Modal } from '../../../../app/modal/Modal';
import ClearIcon from '@mui/icons-material/Clear';
import CheckIcon from '@mui/icons-material/Check';
import React, { useState, useMemo, useCallback } from 'react';
import { HexColorPicker } from 'react-colorful';
import { useTheme } from '@mui/material/styles';
import * as Colors from '@mui/material/colors';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import HtmlComment from '../../../../utils/HtmlComment';
import { getHid } from '../../../../utils/helper';

/**
 * @file Input widget of a string field holding a color: a hex input with a palette picker.
 */

interface IFieldStringColorConfiguration extends IValues {
    hideLabel?: boolean;
}

const muiColors = Colors as { [key: string]: { [key: string | number]: string } };

const MUI_COLOR_PRESETS: Array<{ name: string; key: string }> = [
    { name: "Primary", key: "primary" },
    { name: "Secondary", key: "secondary" },
    { name: "Red", key: "red" },
    { name: "Pink", key: "pink" },
    { name: "Purple", key: "purple" },
    { name: "Deep Purple", key: "deepPurple" },
    { name: "Indigo", key: "indigo" },
    { name: "Blue", key: "blue" },
    { name: "Light Blue", key: "lightBlue" },
    { name: "Cyan", key: "cyan" },
    { name: "Teal", key: "teal" },
    { name: "Green", key: "green" },
    { name: "Light Green", key: "lightGreen" },
    { name: "Lime", key: "lime" },
    { name: "Yellow", key: "yellow" },
    { name: "Amber", key: "amber" },
    { name: "Orange", key: "orange" },
    { name: "Deep Orange", key: "deepOrange" },
    { name: "Brown", key: "brown" },
    { name: "Grey", key: "grey" },
    { name: "Blue Grey", key: "blueGrey" },
];

function resolveColorToHex(color: string | undefined | null, palette: { primary: { main: string }; secondary: { main: string } }): string {
    if (!color) return Colors.grey[400]!;
    if (color.startsWith('#')) return color;
    switch (color) {
        case 'primary': return palette.primary.main;
        case 'secondary': return palette.secondary.main;
        default: return muiColors[color]?.[500] ?? Colors.grey[400]!;
    }
}

function FieldStringColor(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringColorConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, overrides, widget, formConfiguration } = props;
    const path = props.path ?? [];
    const overrideProps = getOverrides("TextField", overrides, path);
    const theme = useTheme();

    const [open, setOpen] = useState(false);
    const [hexInput, setHexInput] = useState('');

    const resolvedColor = useMemo(() => resolveColorToHex(value, theme.palette), [value, theme.palette]);

    const handleOpen = useCallback(() => {
        setHexInput(resolvedColor);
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
        if (/^#[0-9a-fA-F]{6}$/.test(hexInput)) {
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
        if (/^#[0-9a-fA-F]{6}$/.test(hexInput)) {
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
                startAdornment: value ? (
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
                        <HexColorPicker color={hexInput} onChange={handleHexPickerChange} />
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
                                bgcolor: /^#[0-9a-fA-F]{6}$/.test(hexInput) ? hexInput : 'transparent',
                                border: '1px solid',
                                borderColor: 'divider',
                                flexShrink: 0,
                            }}
                        />
                        <IconButton
                            onClick={handleHexConfirm}
                            disabled={!/^#[0-9a-fA-F]{6}$/.test(hexInput)}
                            color="primary"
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
                            {MUI_COLOR_PRESETS.map(({ name, key }) => {
                                const presetHex = resolveColorToHex(key, theme.palette);
                                const isSelected = value === key;
                                return (
                                    <Tooltip key={key} title={name} arrow>
                                        <IconButton
                                            onClick={() => handleSelect(key)}
                                            sx={{
                                                width: 36,
                                                height: 36,
                                                borderRadius: '50%',
                                                bgcolor: presetHex,
                                                border: isSelected ? '2px solid' : '1px solid',
                                                borderColor: isSelected ? 'primary.main' : 'divider',
                                                '&:hover': { opacity: 0.8, bgcolor: presetHex },
                                                p: 0,
                                            }}
                                        >
                                            {isSelected && <CheckIcon sx={{ color: '#fff', fontSize: 16, filter: 'drop-shadow(0 0 1px rgba(0,0,0,0.5))' }} />}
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
