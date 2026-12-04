import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import { Link, Tab, Tabs, Text } from 'herp-ui';
import { useT } from '../../../../../components/translation/Translation';
import DesignerPalettePanel from '../palette/DesignerPalettePanel';
import { LayoutPaletteItems } from '../layout/LayoutPaletteItems';
import { DeleteDropZone } from '../../layouts/LayoutDesignerBottomBar';
import styles from './DesignerFrame.module.css';

/**
 * @file The left palette of the form, display and dashboard designers on herp-ui (handover 10.10):
 * the resizable palette panel with two tabs — the designer's own list (fields, elements) and the
 * layout elements — and the delete drop zone at its foot. While a layout template is chosen the
 * layout tab says the structure is locked, with a link to the layout chooser.
 */

type Props = {
    /** The designer the palette width is kept for. */
    id: string;
    defaultWidth: number;
    /** The first tab: its value and its (untranslated) label, e.g. `{ value: 'fields', label: 'Fields' }`. */
    firstTab: { value: string; label: string };
    /** The first tab's list. */
    children: ReactNode;
    /** The layout structure may be edited (a custom layout, not a template). */
    layoutEditable: boolean;
    /** Opens the layout chooser. */
    onChooseLayout: () => void;
};

export function DesignerPaletteTabs({ id, defaultWidth, firstTab, children, layoutEditable, onChooseLayout }: Props): ReactElement {
    const t = useT();
    const [tab, setTab] = useState<string>(firstTab.value);
    return (
        <DesignerPalettePanel id={id} defaultWidth={defaultWidth}>
            <Tabs value={tab} onChange={(_event, next) => setTab(String(next))} aria-label={t('Palette')} className={styles.tabs}>
                <Tab value={firstTab.value} label={t(firstTab.label)} />
                <Tab value="layout" label={t('Layout')} />
            </Tabs>
            <div className={styles.paletteContent}>
                {tab === firstTab.value && children}
                {tab === 'layout' && layoutEditable && <div className={styles.paletteScroll}><LayoutPaletteItems /></div>}
                {tab === 'layout' && !layoutEditable && (
                    <div className={styles.paletteLocked}>
                        <Text variant="body2" color="muted">
                            {t('Layout structure is locked while a template is selected.')}
                            {' '}
                            <Link component="button" underline="hover" onClick={onChooseLayout}>
                                {t('Click here to change layout')}
                            </Link>
                        </Text>
                    </div>
                )}
            </div>
            <div className={styles.paletteFooter}>
                <DeleteDropZone />
            </div>
        </DesignerPalettePanel>
    );
}
