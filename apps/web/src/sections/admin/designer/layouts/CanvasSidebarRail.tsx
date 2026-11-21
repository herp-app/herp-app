import type { ReactElement } from 'react';
import { useContext } from 'react';
import { Icon, Text } from 'herp-ui';
import {
    isSidebarRailPath,
    SIDEBAR_RAIL_PATH,
    useLayoutDesignerDispatch,
    useLayoutDesignerEditable,
    useLayoutDesignerState,
} from './LayoutDesignerContext';
import { CanvasSlotContext } from './LayoutDesignerCanvas';
import { useT } from '../../../../components/translation/Translation';
import styles from './CanvasSidebarRail.module.css';

/**
 * @file The layout's sidebar rail on the designer canvas: a column right of the layout root, as on
 * the page. Each section shows its header (icon, label) and its slot — through the consumer's slot
 * renderer, so forms, displays and dashboards drop their elements into it like into any slot of the
 * tree; the standalone layout designer shows the slot id. A click selects the rail (its settings:
 * on / off, sections). A rail that is switched off is a slim "off" tab, as long as the layout may
 * be edited; a locked layout (a template in use) shows its rail but does not select it.
 */
export default function CanvasSidebarRail(): ReactElement | null {
    const { sidebarRail, selectedPath } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();
    const slotRenderer = useContext(CanvasSlotContext);
    const editable = useLayoutDesignerEditable();
    const t = useT();
    const enabled = sidebarRail?.enabled === true;
    const selected = isSidebarRailPath(selectedPath);
    const select = editable
        ? (event: React.MouseEvent) => { event.stopPropagation(); dispatch({ type: 'SELECT', path: SIDEBAR_RAIL_PATH }); }
        : (event: React.MouseEvent) => { event.stopPropagation(); };

    if (!enabled) {
        if (!editable) return null;
        return (
            <button
                type="button"
                className={styles.off}
                data-selected={selected ? '' : undefined}
                onClick={select}
            >
                <Icon name="view_sidebar" size="sm" />
                <span className={styles.offLabel}>{t('Sidebar rail · off')}</span>
            </button>
        );
    }

    const sections = sidebarRail?.sections ?? [];
    return (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
        <div className={styles.root} data-selected={selected ? '' : undefined} data-editable={editable ? '' : undefined} onClick={select}>
            <Text variant="caption" color="muted" component="div" className={styles.caption}>{t('Sidebar rail')}</Text>
            {sections.length === 0 && (
                <Text variant="caption" color="muted" component="div" className={styles.empty}>{t('No sections yet')}</Text>
            )}
            {sections.map((section) => (
                <div key={section.id} className={styles.section}>
                    <div className={styles.header}>
                        <Icon name={section.icon || 'view_sidebar'} size="sm" className={styles.icon} />
                        <Text variant="bodyStrong" component="span" className={styles.title}>{t(section.label)}</Text>
                    </div>
                    <div className={styles.slot}>
                        {slotRenderer
                            ? slotRenderer({ id: section.id }, SIDEBAR_RAIL_PATH)
                            : <Text variant="caption" color="muted" component="span">slot:{section.id}</Text>}
                    </div>
                </div>
            ))}
            <Text variant="caption" color="muted" component="div" className={styles.footer}>
                {t('Updated / created · always shown for a record')}
            </Text>
        </div>
    );
}
