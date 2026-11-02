import { IconButton, Tooltip } from '@mui/material';
import ViewSidebarIcon from '@mui/icons-material/ViewSidebar';
import { useCallback } from 'react';
import {
    isPageAreaElement,
    useLayoutDesignerDispatch,
    useLayoutDesignerState,
} from '../../layouts/LayoutDesignerContext';

/**
 * @file Header toggle of the designer canvas between the two views of the page areas: view A
 * shows them inline where they sit in the layout tree (for editing), view B previews them at
 * their page position (rail on the right, header areas at the top). Session only — never saved
 * in the config. Shown only while the layout root holds a page area.
 */
export function PageAreaPreviewToggle() {
    const { root, pageAreaPreview } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();
    const toggle = useCallback(() => dispatch({ type: 'TOGGLE_PAGE_AREA_PREVIEW' }), [dispatch]);

    if (!(root?.elements ?? []).some(isPageAreaElement)) return null;

    return (
        <Tooltip title={pageAreaPreview ? 'Show page areas inline' : 'Preview page areas at their page position'}>
            <IconButton
                size="small"
                onClick={toggle}
                color={pageAreaPreview ? 'primary' : 'default'}
                aria-pressed={!!pageAreaPreview}
            >
                <ViewSidebarIcon fontSize="small" />
            </IconButton>
        </Tooltip>
    );
}
