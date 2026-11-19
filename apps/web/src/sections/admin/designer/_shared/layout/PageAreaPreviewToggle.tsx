import { Tooltip } from '@mui/material';
import { IconButton } from "herp-ui";
import ViewSidebarIcon from '@mui/icons-material/ViewSidebar';
import { useCallback } from 'react';
import { useT } from '../../../../../components/translation/Translation';
import {
    isPageAreaElement,
    useLayoutDesignerDispatch,
    useLayoutDesignerState,
} from '../../layouts/LayoutDesignerContext';

/**
 * @file Header toggle of the designer canvas between the two views of the page areas: view A
 * shows them inline where they sit in the layout tree (for editing), view B previews them at
 * their page position (the header areas at the top). Session only — never saved
 * in the config. Shown only while the layout root holds a page area. Still MUI: it matches the MUI
 * buttons of the designer header around it and moves to herp-ui with the designer sweep.
 */
export function PageAreaPreviewToggle() {
    const { root, pageAreaPreview } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();
    const toggle = useCallback(() => dispatch({ type: 'TOGGLE_PAGE_AREA_PREVIEW' }), [dispatch]);
    const t = useT();

    if (!(root?.elements ?? []).some(isPageAreaElement)) return null;

    return (
        <Tooltip title={pageAreaPreview ? t('Show page areas inline') : t('Preview page areas at their page position')}>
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
