import {
    Box,
    Card,
    CardActionArea,
    CardContent,
    Dialog,
    DialogContent,
    DialogTitle,
    Typography,
} from '@mui/material';
import T from '../../../../components/translation/Translation';
import { ViewTypeTilePreview, type ViewTypeKind } from './ViewTypeTilePreview';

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
                                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                                    <T>{tile.label}</T>
                                </Typography>
                                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                                    <T>{tile.description}</T>
                                </Typography>
                            </CardContent>
                        </CardActionArea>
                    </Card>
                );
            })}
        </Box>
    );
}

export default function ViewTypeChooser({ open, onClose, current, onSelect }: ViewTypeChooserProps) {
    return (
        <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
            <DialogTitle><T>Choose a view type</T></DialogTitle>
            <DialogContent>
                <ViewTypeTileGrid
                    current={current}
                    onSelect={(kind) => {
                        onSelect(kind);
                        onClose();
                    }}
                />
            </DialogContent>
        </Dialog>
    );
}
