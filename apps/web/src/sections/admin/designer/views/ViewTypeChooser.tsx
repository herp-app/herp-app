import { Text } from "herp-ui";
import T, { useT } from '../../../../components/translation/Translation';
import { Modal } from '../../../../app/modal/Modal';
import { ViewTypeTilePreview, type ViewTypeKind } from './ViewTypeTilePreview';
import { VIEW_TYPE_DESIGNERS, VIEW_TYPE_DESIGNER_KEYS } from './viewTypeDesigner';
import styles from './ViewTypeChooser.module.css';

/**
 * @file The view type chooser: one tile per view type, as an inline grid or in a modal.
 * The tiles and their order come from the view type registry (viewTypeDesigner.ts). A tile is a
 * native button styled by a CSS module (herp-ui, handover 10.10).
 */

/**
 * Tile-based viewType chooser. Single-select; picking a tile fires the
 * callback so the host can stage the appropriate `view:update` (and for
 * kanban, allocate the two `field:create` ops for column + weight).
 *
 * `current` highlights the currently active variant so the chooser
 * doubles as a viewType switcher.
 */
export interface ViewTypeChooserProps {
    open: boolean;
    onClose: () => void;
    current?: ViewTypeKind;
    onSelect: (kind: ViewTypeKind) => void;
}

/**
 * The bare tile grid — reused by `ViewTypeChooser` (dialog wrapping) and
 * by `ViewDesignerInner` to show the choices inline whenever the view
 * has no viewType picked yet (replaces the empty-state placeholder).
 */
export function ViewTypeTileGrid({
    current, onSelect,
}: {
    current?: ViewTypeKind;
    onSelect: (kind: ViewTypeKind) => void;
}) {
    return (
        <div className={styles.grid}>
            {VIEW_TYPE_DESIGNER_KEYS.map((kind) => {
                const tile = VIEW_TYPE_DESIGNERS[kind];
                const isCurrent = current === kind;
                return (
                    <button
                        key={kind}
                        type="button"
                        className={styles.tile}
                        data-current={isCurrent ? '' : undefined}
                        aria-pressed={isCurrent}
                        onClick={() => onSelect(kind)}
                    >
                        <span className={styles.picture}>
                            <ViewTypeTilePreview kind={kind} />
                        </span>
                        <span className={styles.text}>
                            <Text variant="subtitle1">
                                <T>{tile.label}</T>
                            </Text>
                            <Text className={styles.description} variant="body2" color="muted">
                                <T>{tile.description}</T>
                            </Text>
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

export default function ViewTypeChooser({ open, onClose, current, onSelect }: ViewTypeChooserProps) {
    const t = useT();
    return (
        <Modal open={open} label={t('Choose a view type')} size="md" onApply={onClose} onClose={onClose}>
            <div className={styles.dialogBody}>
                <ViewTypeTileGrid
                    current={current}
                    onSelect={(kind) => {
                        onSelect(kind);
                        onClose();
                    }}
                />
            </div>
        </Modal>
    );
}
