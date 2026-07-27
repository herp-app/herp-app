import type { SxProps, Theme } from '@mui/material';
import { useState } from 'react';
import { Autocomplete, TextField } from '@mui/material';
import type { IAddFieldOption } from './WorkflowEntityContentWidget';

/**
 * "Add field" autocomplete over the not-yet-present entity/form fields —
 * the shared picker of the entity content form (update mode) and the
 * ask-user prefill editor. Owns its input state; picking an option emits
 * `onAdd(name)` and clears the input.
 */
export default function AddFieldAutocomplete(props: {
    options: IAddFieldOption[];
    onAdd: (name: string) => void;
    label?: string;
    placeholder?: string;
    fullWidth?: boolean;
    sx?: SxProps<Theme>;
}) {
    const { options, onAdd, label, placeholder, fullWidth, sx } = props;
    const [inputValue, setInputValue] = useState('');
    return <Autocomplete<IAddFieldOption>
        options={options}
        value={null}
        inputValue={inputValue}
        onInputChange={(_, next, reason) => setInputValue(reason === 'reset' ? '' : next)}
        onChange={(_, picked) => { if (picked) onAdd(picked.name); }}
        getOptionLabel={(option) => option.label !== option.name ? `${option.label} (${option.name})` : option.name}
        isOptionEqualToValue={(a, b) => a.name === b.name}
        size="small"
        blurOnSelect
        {...(fullWidth !== undefined ? { fullWidth } : {})}
        renderInput={(params) => (
            <TextField
                {...params}
                {...(label !== undefined ? { label, margin: 'normal' as const } : {})}
                {...(placeholder !== undefined ? { placeholder } : {})}
            />
        )}
        {...(sx !== undefined ? { sx } : {})}
    />;
}
