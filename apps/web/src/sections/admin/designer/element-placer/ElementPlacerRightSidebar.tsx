import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';
import { useElementPlacerState } from './ElementPlacerContext';
import LayoutDesignerElementSettings from '../layouts/LayoutDesignerElementSettings';

export interface ElementPlacerRightSidebarProps {
    /** Render the element editor when an element is selected for editing */
    renderElementEditor: (elementId: string) => ReactNode;
    /** Fallback text when nothing is selected */
    emptyText?: string;
}

export default function ElementPlacerRightSidebar({
    renderElementEditor,
    emptyText = 'Select an element to edit its settings.',
}: ElementPlacerRightSidebarProps) {
    const { selectedPath, editElementId } = useElementPlacerState();

    // Element edit takes priority
    if (editElementId) {
        return <>{renderElementEditor(editElementId)}</>;
    }

    // Layout element selected
    if (selectedPath) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                    Element Settings
                </Typography>
                <LayoutDesignerElementSettings />
            </Box>
        );
    }

    // Nothing selected
    return (
        <Box sx={{ p: 1, color: 'text.secondary' }}>
            <Typography variant="body2">
                {emptyText}
            </Typography>
        </Box>
    );
}
