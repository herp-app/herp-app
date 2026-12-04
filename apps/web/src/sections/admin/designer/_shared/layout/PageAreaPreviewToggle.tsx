import { DesignerToolButton } from '../toolbar/DesignerToolbar';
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
 * in the config. Shown only while the layout root holds a page area. A toggle of the designer
 * toolbar (herp-ui).
 */
export function PageAreaPreviewToggle() {
    const { root, pageAreaPreview } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();
    const toggle = useCallback(() => dispatch({ type: 'TOGGLE_PAGE_AREA_PREVIEW' }), [dispatch]);
    const t = useT();

    if (!(root?.elements ?? []).some(isPageAreaElement)) return null;

    return (
        <DesignerToolButton
            icon="view_sidebar"
            label={t('Preview page areas at their page position')}
            active={!!pageAreaPreview}
            onClick={toggle}
        />
    );
}
