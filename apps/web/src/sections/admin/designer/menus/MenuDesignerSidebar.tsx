import { Divider, Text } from "herp-ui";
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import MenuDesignerSidebarPersonaEdit from './MenuDesignerSidebarPersonaEdit';
import MenuDesignerSidebarMenuEdit from './MenuDesignerSidebarMenuEdit';
import T from '../../../../components/translation/Translation';
import { DesignerToolButton } from '../_shared/toolbar/DesignerToolbar';
import u from "../../../../ui/layout/utils.module.css";
import panel from '../_shared/panel/DesignerPanel.module.css';
import styles from './MenuDesignerSidebar.module.css';

/**
 * @file Right sidebar of the menu designer: undo / redo, then the settings of the selected menu item
 * or persona, or a hint when nothing is selected. Built on herp-ui (handover 10.10).
 */

export default function MenuDesignerSidebar() {
    const { selectedPersonaId, selectedMenuId, canUndo, canRedo } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();

    return (
        <div>
            <div className={`${panel.row} ${styles.history}`}>
                <DesignerToolButton
                    icon="undo"
                    label="Undo (Ctrl+Z)"
                    disabled={!canUndo}
                    onClick={() => dispatch({ type: "UNDO" })}
                />
                <DesignerToolButton
                    icon="redo"
                    label="Redo (Ctrl+Shift+Z)"
                    disabled={!canRedo}
                    onClick={() => dispatch({ type: "REDO" })}
                />
            </div>

            <Divider className={styles.divider} />

            {selectedMenuId && <MenuDesignerSidebarMenuEdit />}
            {selectedPersonaId && !selectedMenuId && <MenuDesignerSidebarPersonaEdit />}
            {!selectedPersonaId && !selectedMenuId && (
                <Text className={u.p2} variant="body2" color="muted" align="center">
                    <T>Select a persona or menu item to edit its settings.</T>
                </Text>
            )}
        </div>
    );
}
