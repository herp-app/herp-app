import { Box, Paper } from '@mui/material';
import { useDroppable } from '@dnd-kit/core';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import T from '../../../../components/translation/Translation';

export function DeleteDropZone() {
    const { isOver, setNodeRef } = useDroppable({ id: 'delete-zone' });

    return (
        <Box
            ref={setNodeRef}
            sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 1,
                p: 1.5,
                border: '2px dashed',
                borderColor: isOver ? 'error.main' : 'divider',
                borderRadius: 1,
                bgcolor: isOver ? 'error.light' : 'transparent',
                color: isOver ? 'error.contrastText' : 'text.secondary',
                transition: 'all 0.2s ease',
                minWidth: 120,
                flexGrow: 1,
            }}
        >
            <DeleteOutlineIcon fontSize="small" />
            <T>Drop here to delete</T>
        </Box>
    );
}

export default function LayoutDesigner2BottomBar() {
    return (
        <Paper
            elevation={2}
            sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                px: 2,
                py: 1,
                borderTop: 1,
                borderColor: 'divider',
            }}
        >
            <DeleteDropZone />
        </Paper>
    );
}
