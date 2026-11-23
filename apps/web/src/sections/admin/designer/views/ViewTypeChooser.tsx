import {
    Box,
    Card,
    CardActionArea,
    CardContent,
} from '@mui/material';
import { Text } from "herp-ui";
import T, { useT } from '../../../../components/translation/Translation';
import { Modal } from '../../../../app/modal/Modal';
import { ViewTypeTilePreview, type ViewTypeKind } from './ViewTypeTilePreview';
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file The view type chooser: one tile per view type (table, kanban, card list, list and detail),
 * as an inline grid or in a modal.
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

const TILES: Array<{ kind: ViewTypeKind; label: string; description: string }> = [
    {
        kind: 'table',
        label: 'Table',
        description: 'Rows + columns. Sortable headers, optional pagination, optional filter bar.',
    },
    {
        kind: 'kanban',
        label: 'Kanban',
        description: 'Cards grouped into columns. Drag to reorder; pick which enumeration field drives columns.',
    },
    {
        kind: 'cardList',
        label: 'Card List',
        description: 'A flat, paginated grid of cards rendered by a Display. Configurable column count, filter, sort and pagination.',
    },
    {
        kind: 'listDetail',
        label: 'List and detail',
        description: 'A list beside the record it opens. Each item is drawn by a Display; a click shows the record in the pane next to the list.',
    },
];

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
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 2, pt: 1 }}>
            {TILES.map((tile) => {
                const isCurrent = current === tile.kind;
                return (
                    <Card
                        key={tile.kind}
                        variant="outlined"
                        sx={{
                            borderColor: isCurrent ? 'primary.main' : 'divider',
                            borderWidth: isCurrent ? 2 : 1,
                        }}
                    >
                        <CardActionArea onClick={() => onSelect(tile.kind)}>
                            <Box sx={{ p: 2, pb: 0, color: isCurrent ? 'primary.main' : 'text.secondary' }}>
                                <ViewTypeTilePreview kind={tile.kind} />
                            </Box>
                            <CardContent>
                                <Text variant="subtitle1">
                                    <T>{tile.label}</T>
                                </Text>
                                <Text className={u.mt05} variant="body2" color="muted">
                                    <T>{tile.description}</T>
                                </Text>
                            </CardContent>
                        </CardActionArea>
                    </Card>
                );
            })}
        </Box>
    );
}

export default function ViewTypeChooser({ open, onClose, current, onSelect }: ViewTypeChooserProps) {
    const t = useT();
    return (
        <Modal open={open} label={t('Choose a view type')} size="md" onApply={onClose} onClose={onClose}>
            <Box sx={{ p: 2 }}>
                <ViewTypeTileGrid
                    current={current}
                    onSelect={(kind) => {
                        onSelect(kind);
                        onClose();
                    }}
                />
            </Box>
        </Modal>
    );
}
