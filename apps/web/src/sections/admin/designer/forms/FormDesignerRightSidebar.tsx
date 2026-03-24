import { Box, Typography } from '@mui/material';
import T from '../../../../components/translation/Translation';
import { useFormDesignerState } from './FormDesignerContext';
import LayoutDesignerElementSettings from '../layouts/LayoutDesignerElementSettings';
import SubLayoutContextBridge from './fieldDesignerWidgets/SubLayoutContextBridge';
import FieldEditPanel from './sidebar/FieldEditPanel';

export default function FormDesignerRightSidebar() {
    const { selectedPath, editFieldById, activeSubLayout } = useFormDesignerState();

    // Field edit takes priority
    if (editFieldById) {
        return <FieldEditPanel />;
    }

    // Layout element selected
    if (selectedPath) {
        const settings = (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                    <T>Element Settings</T>
                </Typography>
                <LayoutDesignerElementSettings />
            </Box>
        );

        // Wrap in sub-layout context bridge when editing a sub-layout element
        if (activeSubLayout) {
            return (
                <SubLayoutContextBridge fieldHid={activeSubLayout}>
                    {settings}
                </SubLayoutContextBridge>
            );
        }

        return settings;
    }

    // Nothing selected
    return (
        <Box sx={{ p: 1, color: 'text.secondary' }}>
            <Typography variant="body2">
                <T>Select an element or field to edit its settings.</T>
            </Typography>
        </Box>
    );
}
