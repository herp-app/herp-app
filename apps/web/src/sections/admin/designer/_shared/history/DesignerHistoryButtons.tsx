import { Button, Icon } from "herp-ui";
import { useT } from '../../../../../components/translation/Translation';
import { DesignerToolButton } from '../toolbar/DesignerToolbar';
import { useHistory, useHistoryFlags } from './HistoryProvider';
import styles from './DesignerHistoryButtons.module.css';

/**
 * @file Undo / redo of the designers on herp-ui: the shared history hook and its buttons, icon
 * buttons with a tooltip (the designer toolbar's `DesignerToolButton`) or labelled text buttons.
 */

/**
 * Unified history actions wired to the central `<HistoryProvider>`. Single
 * chronological undo/redo across LayoutDesigner, ElementPlacer, and any
 * future module that registers itself.
 */
export function useDesignerHistoryActions() {
    const history = useHistory();
    const flags = useHistoryFlags();
    return {
        undo: history.undo,
        redo: history.redo,
        canUndo: flags.canUndo,
        canRedo: flags.canRedo,
    };
}

interface DesignerHistoryButtonsProps {
    size?: 'small' | 'medium';
    /** 'icon' = compact icon buttons (default). 'text' = labeled Buttons. */
    variant?: 'icon' | 'text';
}

/**
 * Single Undo + Redo control covering all designer history, on herp-ui (the designer toolbar's look).
 * Mount once per designer instance — typically in the designer's toolbar. Must be rendered
 * inside `<HistoryProvider>` (throws otherwise).
 */
export function DesignerHistoryButtons({ size = 'small', variant = 'icon' }: DesignerHistoryButtonsProps) {
    const t = useT();
    const { undo, redo, canUndo, canRedo } = useDesignerHistoryActions();

    if (variant === 'text') {
        return (
            <span className={styles.pair}>
                <Button size={size} startIcon={<Icon name="undo" size="md" />} disabled={!canUndo} onClick={undo}>{t('Undo')}</Button>
                <Button size={size} startIcon={<Icon name="redo" size="md" />} disabled={!canRedo} onClick={redo}>{t('Redo')}</Button>
            </span>
        );
    }
    return (
        <span className={styles.pair}>
            <DesignerToolButton icon="undo" label={t('Undo (Ctrl+Z)')} disabled={!canUndo} onClick={undo} />
            <DesignerToolButton icon="redo" label={t('Redo (Ctrl+Shift+Z)')} disabled={!canRedo} onClick={redo} />
        </span>
    );
}
