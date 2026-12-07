import { DeleteDropZone } from '../_shared/frame/DeleteDropZone';
import styles from './LayoutDesignerBottomBar.module.css';

/**
 * @file Bottom bar of the layout designer: the delete drop zone across the bar. The zone itself is
 * the shared `DeleteDropZone` (re-exported here for the callers that import it from this file).
 */

export { DeleteDropZone };

export default function LayoutDesignerBottomBar() {
    return (
        <div className={styles.bar}>
            <DeleteDropZone />
        </div>
    );
}
