import React from 'react';
import { Box, IconButton } from '@mui/material';
import red from '@mui/material/colors/red';
import RemoveIcon from '@mui/icons-material/Remove';

/**
 * Hover-revealed remove button appended to a form row — the shared
 * `fieldWrapper` scaffold of the entity content form and the ask-user
 * prefill editor. The button stays invisible until the row is hovered.
 */
export default function RemovableFieldRow(props: {
    children: React.ReactElement;
    onRemove: () => void;
    /** Optional test id on the remove button. */
    testId?: string;
}) {
    const { children, onRemove, testId } = props;
    return <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, '&:hover .removable-field-row-remove': { opacity: 1 } }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
        <IconButton
            className="removable-field-row-remove"
            aria-label="Remove field"
            {...(testId !== undefined ? { 'data-testid': testId } : {})}
            onClick={onRemove}
            sx={{
                mt: 3.5,
                width: '25px',
                height: '25px',
                minWidth: '25px',
                minHeight: '25px',
                backgroundColor: red[700],
                color: '#fff',
                opacity: 0,
                transition: 'opacity 300ms ease-out',
            }}
        >
            <RemoveIcon fontSize="small" />
        </IconButton>
    </Box>;
}
