import type { IField, IFieldWidget, IView } from 'herp-types';
import {
    Box,
    Button,
    Dialog,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    Popover,
    Stack,
    Switch,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import WidgetsIcon from '@mui/icons-material/Widgets';
import { useMemo, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import { SortableList } from '../../_shared/SortableList';
import { WidgetConfigurator } from '../../_shared/widget/WidgetConfigurator';

/**
 * Table columns editor — list each column with a sortable toggle + remove
 * button, plus an "Add column" picker showing the entity's fields that
 * aren't already wired up.
 */
export function TableColumnsEditor({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const table = view.viewType.table!;
    const columns = table.columns ?? [];
    const entityFields = view.entity?.fields as Record<string, { name?: string; label?: string; _hid?: unknown }> | undefined;

    const fieldHidFor = (col: typeof columns[number]): string | undefined => {
        const f = col.field as unknown;
        if (!f) return undefined;
        if (typeof f === 'string') return f;
        if (typeof f === 'object' && f !== null && '_hid' in f) {
            return String((f as { _hid: unknown })._hid);
        }
        return undefined;
    };

    const usedFieldHids = useMemo(() => {
        const set = new Set<string>();
        for (const c of columns) {
            const h = fieldHidFor(c);
            if (h) set.add(h);
        }
        return set;
    }, [columns]);

    const availableFields = useMemo(() => {
        if (!entityFields) return [];
        return Object.values(entityFields).filter((f) => {
            const hid = f._hid ? String(f._hid) : undefined;
            return hid && !usedFieldHids.has(hid);
        });
    }, [entityFields, usedFieldHids]);

    const updateColumns = (next: typeof columns) => {
        onViewTypeChange({ ...view.viewType, table: { ...table, columns: next } });
    };

    const handleAdd = (fieldHid: string) => {
        const field = entityFields && Object.values(entityFields).find((f) => String(f._hid) === fieldHid);
        if (!field) return;
        updateColumns([...columns, { field } as typeof columns[number]]);
    };
    const handleRemove = (idx: number) => {
        updateColumns(columns.filter((_, i) => i !== idx));
    };
    const handleToggleSortable = (idx: number, sortable: boolean) => {
        const next = columns.slice();
        next[idx] = { ...next[idx], sortable };
        updateColumns(next);
    };

    // Per-column display-widget override. `widget` is a FieldWidget hid
    // (or, freshly loaded from the resolver, a populated object) — extract
    // the hid for the selector + label.
    const widgetHidFor = (col: typeof columns[number]): string | undefined => {
        const w = (col as { widget?: unknown }).widget;
        if (!w) return undefined;
        if (typeof w === 'string') return w;
        if (typeof w === 'object' && w !== null && '_hid' in w) {
            return String((w as { _hid: unknown })._hid);
        }
        return undefined;
    };
    const handleSetWidget = (idx: number, widgetHid: string | undefined) => {
        const next = columns.slice();
        next[idx] = { ...next[idx], widget: widgetHid } as typeof columns[number];
        updateColumns(next);
    };

    const columnKey = (col: typeof columns[number], idx: number): string => {
        const h = col.field && (col.field as { _hid?: unknown })._hid;
        return h ? String(h) : `col-${idx}`;
    };

    // "+" button anchors a popover with the available entity fields.
    // Clicking a field appends it as a new column. Mirrors the
    // ActionsList add-flow (button > popover > list) so the two
    // sections feel consistent.
    const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);

    return (
        <Stack spacing={1}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">
                    <T>Drag to reorder. Toggle sort per column.</T>
                </Typography>
                <Button
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={(e) => setAddAnchor(e.currentTarget)}
                    disabled={availableFields.length === 0}
                >
                    <T>Add</T>
                </Button>
            </Box>
            {columns.length === 0 && (
                <Typography variant="caption" color="text.secondary">
                    <T>No columns yet — use the Add button.</T>
                </Typography>
            )}
            <SortableList
                items={columns}
                getId={(col) => columnKey(col, columns.indexOf(col))}
                onReorder={updateColumns}
                renderItem={(col, idx, dragHandleProps, rowProps) => {
                    const f = col.field as unknown as { name?: string; label?: string };
                    return (
                        <Box
                            ref={rowProps.ref}
                            style={rowProps.style}
                            sx={{
                                display: 'flex', alignItems: 'center', gap: 1,
                                p: 1, borderRadius: 1, border: 1, borderColor: 'divider',
                                bgcolor: 'background.paper',
                            }}
                        >
                            <Box
                                component="span"
                                {...dragHandleProps}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    color: 'text.secondary',
                                    cursor: 'grab',
                                    '&:active': { cursor: 'grabbing' },
                                }}
                            >
                                <DragIndicatorIcon fontSize="small" />
                            </Box>
                            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                                <Typography variant="body2" noWrap>{f?.label || f?.name || '—'}</Typography>
                                <Typography variant="caption" color="text.secondary" noWrap>{f?.name}</Typography>
                            </Box>
                            <FormControlLabel
                                control={
                                    <Switch
                                        size="small"
                                        checked={!!col.sortable}
                                        onChange={(_, v) => handleToggleSortable(idx, v)}
                                    />
                                }
                                label={<Typography variant="caption"><T>Sort</T></Typography>}
                                sx={{ mr: 0 }}
                            />
                            <ColumnWidgetChooserButton
                                field={col.field as unknown as IField}
                                currentWidgetHid={widgetHidFor(col)}
                                onCommit={(hid) => handleSetWidget(idx, hid)}
                            />
                            <IconButton size="small" onClick={() => handleRemove(idx)}>
                                <CloseIcon fontSize="small" />
                            </IconButton>
                        </Box>
                    );
                }}
            />
            <Popover
                open={!!addAnchor}
                anchorEl={addAnchor}
                onClose={() => setAddAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
                <Stack spacing={0.25} sx={{ p: 1, minWidth: 220 }}>
                    {availableFields.length === 0 ? (
                        <Typography variant="caption" color="text.secondary" sx={{ p: 1 }}>
                            <T>All entity fields are already in use.</T>
                        </Typography>
                    ) : (
                        availableFields.map((f) => (
                            <Button
                                key={String(f._hid)}
                                size="small"
                                sx={{ justifyContent: 'flex-start', textTransform: 'none' }}
                                onClick={() => {
                                    handleAdd(String(f._hid));
                                    setAddAnchor(null);
                                }}
                            >
                                {f.label || f.name}
                            </Button>
                        ))
                    )}
                </Stack>
            </Popover>
        </Stack>
    );
}


/**
 * Per-column display-widget override picker. Opens a dialog hosting the
 * shared WidgetConfigurator in display mode, bound to THIS column's own
 * widget via `existingWidgetHidOverride`. The selector is handed a field
 * stripped of its default widgets — it only ever sees/edits the column's
 * override, never the field's `defaultDisplayWidget` (which is the
 * fallback used when a column has no override). Picking the selector's
 * "Use default" option commits null, clearing the column override so the
 * runtime falls back to that field default — so a separate reset button
 * here would be redundant.
 */
function ColumnWidgetChooserButton({
    field, currentWidgetHid, onCommit,
}: {
    field: IField;
    currentWidgetHid?: string;
    onCommit: (widgetHid: string | undefined) => void;
}) {
    const [open, setOpen] = useState(false);
    const fieldHid = String((field as { _hid?: unknown })?._hid ?? '');

    return (
        <>
            <IconButton
                size="small"
                onClick={() => setOpen(true)}
                title="Display widget"
                color={currentWidgetHid ? 'primary' : 'default'}
            >
                <WidgetsIcon fontSize="small" />
            </IconButton>

            <Dialog open={open} onClose={() => setOpen(false)} maxWidth="lg" fullWidth>
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <T>Select Column Display Widget</T>
                    <IconButton size="small" onClick={() => setOpen(false)}>
                        <CloseIcon fontSize="small" />
                    </IconButton>
                </DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    {fieldHid
                        ? <WidgetConfigurator
                            hid={fieldHid}
                            mode="display"
                            field={field}
                            nameMode="variant"
                            existingWidgetHidOverride={currentWidgetHid ?? null}
                            onWidgetCommit={(widget: IFieldWidget | null) => {
                                onCommit(widget && widget._hid ? String(widget._hid) : undefined);
                            }}
                        />
                        : <Typography variant="caption" color="text.secondary">
                            <T>This column's field could not be resolved.</T>
                        </Typography>}
                </DialogContent>
            </Dialog>
        </>
    );
}
