import type { IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IMenu } from 'herp-types';
import { Button, IconButton } from "herp-ui";
import { Box, InputAdornment, TextField } from '@mui/material';
import ClearIcon from '@mui/icons-material/Clear';
import React from 'react';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import { useT } from '../../../../../components/translation/Translation';
import MenuChooser from '../../../../../components/menus/MenuChooser';
import { isFieldInputDisabled } from '../../../../../components/fields/FieldUtils';

/**
 * @file Admin input widget for a Menu reference: the selected menu's label plus a "Choose" button
 * opening the MenuChooser tree. Not a generically registered input widget — wired only as a
 * `componentByPath` override (EntityForm's `defaultMenu`, the workflow navigate node's `menu`).
 */

/**
 * Input widget for a `reference: { type: 'Menu' }` field. Renders the selected
 * menu's label with a "Choose" button that opens the shared {@link MenuChooser}
 * tree picker — a much cleaner UX than the generic reference autocomplete for
 * menus (which live in a persona tree, not a flat list). Used via a form
 * `componentByPath` override (e.g. the entity's `defaultMenu`).
 */
export default function MenuReferenceWidget(
    props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget>,
) {
    const { value, onChange, field, error, errorShow, formConfiguration } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const t = useT();
    const [open, setOpen] = React.useState(false);
    const { data: menus } = useConfiguration<IMenu[]>('/menus');

    const selectedHid = value ? getHid(value) : '';
    const selected = selectedHid ? (menus ?? []).find((m) => String(m._hid) === selectedHid) : undefined;
    const label = selected ? t(selected.label) : selectedHid;

    return (
        <Box>
            <TextField
                fullWidth
                label={t(field.label ?? 'Menu')}
                value={label}
                placeholder={t('No menu selected')}
                error={!!error && errorShow}
                helperText={errorShow ? error : undefined}
                disabled={disabled}
                onClick={disabled ? undefined : () => setOpen(true)}
                InputProps={{
                    readOnly: true,
                    endAdornment: disabled ? undefined : (
                        <InputAdornment position="end">
                            {selectedHid && (
                                <IconButton
                                    size="small"
                                    aria-label="clear"
                                    onClick={(e) => { e.stopPropagation(); onChange(''); }}
                                >
                                    <ClearIcon fontSize="small" />
                                </IconButton>
                            )}
                            <Button size="small" onClick={() => setOpen(true)}>{t('Choose')}</Button>
                        </InputAdornment>
                    ),
                }}
            />
            <MenuChooser
                open={open}
                value={selectedHid}
                onClose={() => setOpen(false)}
                onSelect={(hid) => onChange(hid)}
                title="Select default menu"
            />
        </Box>
    );
}
