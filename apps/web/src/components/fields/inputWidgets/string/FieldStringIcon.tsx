import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment, IconButton, Tooltip, Box } from '@mui/material';
import { Modal } from '../../../../app/modal/Modal';
import { Icon as MuiIcon } from '@mui/material';
import ClearIcon from '@mui/icons-material/Clear';
import React, { useState, useMemo } from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import MATERIAL_ICON_NAMES from './iconNames';
import HtmlComment from '../../../../utils/HtmlComment';
import { getHid } from '../../../../utils/helper';

/**
 * @file Input widget of a string field holding an icon name, with an icon picker.
 */

interface IFieldStringIconConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldStringIcon(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringIconConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, overrides, widget, formConfiguration } = props;
    const path = props.path ?? [];
    const overrideProps = getOverrides("TextField", overrides, path);

    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');

    const filteredIcons = useMemo(() => {
        if (!search) return MATERIAL_ICON_NAMES;
        const lower = search.toLowerCase();
        return MATERIAL_ICON_NAMES.filter(name => name.includes(lower));
    }, [search]);

    const handleSelect = (iconName: string) => {
        onChange(iconName, path);
        onBlur(iconName);
        setOpen(false);
        setSearch('');
    };

    const handleClear = (e: React.MouseEvent) => {
        e.stopPropagation();
        onChange(null, path);
        onBlur(null);
    };

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldStringIcon" />
        <TextField
            id={getHid(field._hid)}
            label={widget?.configuration?.hideLabel ? null : t(field.label)}
            required={!field.optional}
            disabled={isFieldInputDisabled(field, formConfiguration)}
            error={!!(errorShow && error)}
            helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
            margin="normal"
            style={{ width: "100%" }}
            value={value ?? ""}
            onClick={() => setOpen(true)}
            onFocus={onFocus}
            InputProps={{
                readOnly: true,
                startAdornment: value ? (
                    <InputAdornment position="start">
                        <MuiIcon fontSize="small">{value}</MuiIcon>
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
            label={t("Select Icon")}
            size="md"
            onApply={() => { setOpen(false); setSearch(''); }}
            onClose={() => { setOpen(false); setSearch(''); }}
        >
            <Box sx={{ p: 2 }}>
                <TextField
                    autoFocus
                    placeholder={t("Search icons...")}
                    fullWidth
                    size="small"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    sx={{ mb: 2, mt: 1 }}
                />
                <Box
                    sx={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(48px, 1fr))',
                        gap: 0.5,
                        maxHeight: 400,
                        overflowY: 'auto',
                    }}
                >
                    {filteredIcons.map(name => (
                        <Tooltip key={name} title={name} arrow>
                            <IconButton
                                onClick={() => handleSelect(name)}
                                sx={{
                                    borderRadius: 1,
                                    bgcolor: value === name ? 'action.selected' : 'transparent',
                                    '&:hover': { bgcolor: 'action.hover' },
                                }}
                            >
                                <MuiIcon fontSize="small">{name}</MuiIcon>
                            </IconButton>
                        </Tooltip>
                    ))}
                </Box>
                {filteredIcons.length === 0 && (
                    <Box sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>
                        {t("No icons found")}
                    </Box>
                )}
            </Box>
        </Modal>
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldStringIcon;
