import type { IMenu, IView } from 'herp-types';
import { Button, Icon, Text } from "herp-ui";
import { useState } from 'react';
import T from '../../../../../components/translation/Translation';
import MenuQuickCreate from '../../menus/MenuQuickCreate';
import outer from "../../../../../ui/spacing/outerSpacing.module.css";
import panel from '../../_shared/panel/DesignerPanel.module.css';

/** @file The view designer's block of the view's navigation entry (herp-ui, handover 10.10). */

/**
 * Inline create-menu-entry block. Lives directly above `ActionsList` so
 * the user sets up the view's menu first — actions then attach below as
 * children of that menu (clean breadcrumb chain).
 */
export function ViewMenuBlock({ view, viewMenu }: { view: IView; viewMenu: IMenu | undefined }) {
    const [createOpen, setCreateOpen] = useState(false);
    const viewHid = String(view._hid);

    return (
        <div>
            <Text variant="caption" color="muted">
                <T>The navigation entry that opens this view. Actions attach as its children.</T>
            </Text>
            {viewMenu ? (
                <div className={panel.valueBox}>
                    <Text variant="body2">{viewMenu.label}</Text>
                </div>
            ) : (
                <Button
                    variant="contained"
                    size="small"
                    startIcon={<Icon name="add" size="md" />}
                    onClick={() => setCreateOpen(true)} className={outer.mt1}
                >
                    <T>Create menu entry</T>
                </Button>
            )}
            <MenuQuickCreate
                open={createOpen}
                onClose={() => setCreateOpen(false)}
                linkHid={viewHid}
                bundle={view.bundle}
                suggestedLabel={view.label}
                suggestedIcon="table_view"
                // View menus are normal navigation items, not hidden
                // actions — they need to surface in the left sidebar.
                defaultHiddenInLeftSidebar={false}
            />
        </div>
    );
}
