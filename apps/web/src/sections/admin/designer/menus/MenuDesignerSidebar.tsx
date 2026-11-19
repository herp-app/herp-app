import { Box, Divider, Tooltip } from '@mui/material';
import { IconButton, Text } from "herp-ui";
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import MenuDesignerSidebarPersonaEdit from './MenuDesignerSidebarPersonaEdit';
import MenuDesignerSidebarMenuEdit from './MenuDesignerSidebarMenuEdit';
import T from '../../../../components/translation/Translation';
import u from "../../../../ui/layout/utils.module.css";

export default function MenuDesignerSidebar() {
    const { selectedPersonaId, selectedMenuId, canUndo, canRedo } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();

    return (
        <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1 }}>
                <Tooltip title="Undo (Ctrl+Z)">
                    <span>
                        <IconButton
                            size="small"
                            disabled={!canUndo}
                            onClick={() => dispatch({ type: "UNDO" })}
                        >
                            <UndoIcon fontSize="small" />
                        </IconButton>
                    </span>
                </Tooltip>
                <Tooltip title="Redo (Ctrl+Shift+Z)">
                    <span>
                        <IconButton
                            size="small"
                            disabled={!canRedo}
                            onClick={() => dispatch({ type: "REDO" })}
                        >
                            <RedoIcon fontSize="small" />
                        </IconButton>
                    </span>
                </Tooltip>
            </Box>

            <Divider sx={{ mb: 2 }} />

            {selectedMenuId && <MenuDesignerSidebarMenuEdit />}
            {selectedPersonaId && !selectedMenuId && <MenuDesignerSidebarPersonaEdit />}
            {!selectedPersonaId && !selectedMenuId && (
                <Text className={u.p2} variant="body2" color="muted" align="center">
                    <T>Select a persona or menu item to edit its settings.</T>
                </Text>
            )}
        </Box>
    );
}
