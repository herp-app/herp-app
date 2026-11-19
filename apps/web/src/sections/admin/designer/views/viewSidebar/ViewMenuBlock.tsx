import type { IMenu, IView } from 'herp-types';
import { Button } from "herp-ui";
import { Box, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useState } from 'react';
import T from '../../../../../components/translation/Translation';
import MenuQuickCreate from '../../menus/MenuQuickCreate';
import outer from "../../../../../ui/spacing/outerSpacing.module.css";

/**
 * Inline create-menu-entry block. Lives directly above `ActionsList` so
 * the user sets up the view's menu first — actions then attach below as
 * children of that menu (clean breadcrumb chain).
 */
export function ViewMenuBlock({ view, viewMenu }: { view: IView; viewMenu: IMenu | undefined }) {
    const [createOpen, setCreateOpen] = useState(false);
    const viewHid = String(view._hid);

    return (
        <Box>
            <Typography variant="caption" color="text.secondary">
                <T>The navigation entry that opens this view. Actions attach as its children.</T>
            </Typography>
            {viewMenu ? (
                <Box sx={{ mt: 1, p: 1, borderRadius: 1, bgcolor: 'action.hover' }}>
                    <Typography variant="body2">{viewMenu.label}</Typography>
                </Box>
            ) : (
                <Button
                    variant="contained"
                    size="small"
                    startIcon={<AddIcon />}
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
        </Box>
    );
}
