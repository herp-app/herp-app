import { useAtomValue } from 'jotai';
import { layoutFormInfoAtom } from './LayoutFormInfoContext';
import { useLayoutSlotState } from './LayoutSlotState';
import { useT } from '../translation/Translation';
import styles from './EmptyFieldsCount.module.css';

/**
 * @file The platform's "+N empty" note in a layout container header: how many fields inside this
 * container (nested containers included) are hidden because they are empty. Reads the container's
 * scoped empty-field list and renders only while the layout actually hides empty fields.
 */

export default function EmptyFieldsCount() {
    const t = useT();
    const { emptyFieldPath } = useAtomValue(layoutFormInfoAtom);
    const { hidingEmpty } = useLayoutSlotState();
    const count = emptyFieldPath.length;
    if (!hidingEmpty || count === 0) return null;
    return <span className={styles.root} data-testid="empty-fields-count">{t('+$count empty', { $count: count })}</span>;
}
