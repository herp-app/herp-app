import { Box, Typography } from '@mui/material';
import T from '../../../../components/translation/Translation';
import { useFormDesignerState } from './FormDesignerContext';
import LayoutDesignerElementSettings from '../layouts/LayoutDesignerElementSettings';
import SubLayoutContextBridge from './fieldDesignerWidgets/SubLayoutContextBridge';
import FieldEditPanel from './sidebar/FieldEditPanel';
import ElementPlacerRightSidebar from '../element-placer/ElementPlacerRightSidebar';

export default function FormDesignerRightSidebar() {
    const { activeSubLayout } = useFormDesignerState();

    return (
        <ElementPlacerRightSidebar
            renderElementEditor={() => <FieldEditPanel />}
            renderLayoutSettings={() => {
                const settings = (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                            <T>Element Settings</T>
                        </Typography>
                        <LayoutDesignerElementSettings />
                    </Box>
                );
                if (activeSubLayout) {
                    return (
                        <SubLayoutContextBridge fieldHid={activeSubLayout}>
                            {settings}
                        </SubLayoutContextBridge>
                    );
                }
                return settings;
            }}
            emptyText="Select an element or field to edit its settings."
        />
    );
}
