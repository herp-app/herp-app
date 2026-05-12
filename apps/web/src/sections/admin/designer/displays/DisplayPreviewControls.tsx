import type { IBundle, IEntity, IValues } from 'herp-types';
import {
    Box,
    Button,
    Chip,
    Dialog,
    DialogContent,
    DialogTitle,
    IconButton,
    List,
    ListItemButton,
    ListItemText,
    TextField,
    Typography,
    ToggleButton,
    ToggleButtonGroup,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import { useEffect, useMemo, useState } from 'react';
import useContent from '../../../../utils/useContent';
import useContentById from '../../../../utils/useContentById';
import { getBundleName, getLabel } from '../../../../utils/helper';
import {
    useDisplayPreview,
    useDisplayPreviewActions,
    type DisplayPreviewMode,
} from './DisplayPreviewContext';

/**
 * Header controls for the DisplayDesigner preview:
 *   - Structure / Preview toggle.
 *   - Content picker chip → opens a modal listing entity contents; on pick,
 *     `useContentById` resolves the full values and feeds them into the
 *     shared `DisplayPreviewContext`.
 *
 * Designed for the SectionHeader `actions` slot — compact, no internal layout
 * surprises beyond the modal mount.
 */
export function DisplayPreviewControls({ entity }: { entity: IEntity }) {
    const { mode, contentId } = useDisplayPreview();
    const { setMode, setContent } = useDisplayPreviewActions();
    const [pickerOpen, setPickerOpen] = useState(false);

    // Resolve the content's full values whenever a contentId is picked. Push
    // them into the context as soon as they arrive so the canvas re-renders
    // with real data.
    const fullContentId = useMemo<string | undefined>(() => {
        if (!contentId) return undefined;
        // Picker returns just the doc's _hid (e.g. `Content__bundle__entity.abc123`).
        return contentId;
    }, [contentId]);
    const { data: pickedValues } = useContentById<IValues>(fullContentId);
    useEffect(() => {
        if (!contentId) return;
        setContent(contentId, pickedValues ?? undefined);
    }, [contentId, pickedValues, setContent]);

    const handlePick = (id: string | undefined) => {
        setContent(id, undefined);
        // If user picks while in structure, auto-switch to preview to make the
        // choice visible. Clearing the pick (id undefined) keeps current mode.
        if (id) setMode('preview');
        setPickerOpen(false);
    };

    const handleClearContent = () => {
        setContent(undefined, undefined);
    };

    return (
        <>
            <ToggleButtonGroup
                size="small"
                exclusive
                value={mode}
                onChange={(_, next: DisplayPreviewMode | null) => {
                    if (!next) return;
                    setMode(next);
                    // Switching to preview without a picked content → open the
                    // picker straight away. Otherwise the user lands on a
                    // canvas that still shows structure (no values to render).
                    if (next === 'preview' && !contentId) setPickerOpen(true);
                }}
                sx={{ mr: 0.5 }}
            >
                <ToggleButton value="structure" sx={{ textTransform: 'none', py: 0.25 }}>
                    <ViewModuleIcon sx={{ fontSize: 16, mr: 0.5 }} />
                    Structure
                </ToggleButton>
                <ToggleButton value="preview" sx={{ textTransform: 'none', py: 0.25 }}>
                    <VisibilityIcon sx={{ fontSize: 16, mr: 0.5 }} />
                    Preview
                </ToggleButton>
            </ToggleButtonGroup>
            <Chip
                size="small"
                variant="outlined"
                color={contentId ? 'primary' : 'default'}
                label={pickedValues
                    ? (getLabel(pickedValues) || contentId)
                    : 'Pick content…'}
                onClick={() => setPickerOpen(true)}
                onDelete={contentId ? handleClearContent : undefined}
                sx={{ maxWidth: 220 }}
            />
            <DisplayContentPickerModal
                open={pickerOpen}
                entity={entity}
                currentContentId={contentId}
                onClose={() => setPickerOpen(false)}
                onSelect={handlePick}
            />
        </>
    );
}

/**
 * Modal listing all contents for an entity. Loads `/content/<bundle>/<entity>`
 * and renders a searchable list. Clicking an entry passes its `_hid` to
 * `onSelect` and closes.
 */
function DisplayContentPickerModal({
    open, entity, currentContentId, onClose, onSelect,
}: {
    open: boolean;
    entity: IEntity;
    currentContentId?: string;
    onClose: () => void;
    onSelect: (contentId: string | undefined) => void;
}) {
    const [search, setSearch] = useState('');
    const bundleName = useMemo<string>(() => {
        return getBundleName(entity.bundle as string | IBundle);
    }, [entity.bundle]);
    const path = useMemo<string | undefined>(() => {
        if (!bundleName || !entity.name) return undefined;
        return `/content/${bundleName}/${entity.name}`;
    }, [bundleName, entity.name]);

    const { data: list, isFetching } = useContent<IValues>(open ? path : undefined);
    const visible = useMemo<IValues[]>(() => {
        const arr = list?.data ?? [];
        if (!search) return arr;
        const s = search.toLowerCase();
        return arr.filter((c) => getLabel(c).toLowerCase().includes(s));
    }, [list, search]);

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                Pick preview content
                <IconButton size="small" onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>
            <DialogContent dividers>
                <TextField
                    size="small"
                    fullWidth
                    placeholder="Search…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    sx={{ mb: 1 }}
                    autoFocus
                />
                {currentContentId && (
                    <Box sx={{ mb: 1 }}>
                        <Button size="small" onClick={() => onSelect(undefined)}>
                            Clear selection
                        </Button>
                    </Box>
                )}
                {isFetching && (
                    <Typography variant="body2" color="text.secondary" sx={{ p: 1 }}>
                        Loading…
                    </Typography>
                )}
                {!isFetching && visible.length === 0 && (
                    <Typography variant="body2" color="text.secondary" sx={{ p: 1 }}>
                        {search ? 'No matching content.' : `No content for ${bundleName}/${entity.name} yet.`}
                    </Typography>
                )}
                <List dense sx={{ maxHeight: 400, overflow: 'auto' }}>
                    {visible.map((c) => {
                        const id = String(c._hid);
                        const label = getLabel(c) || id;
                        const isCurrent = id === currentContentId;
                        return (
                            <ListItemButton
                                key={id}
                                selected={isCurrent}
                                onClick={() => onSelect(id)}
                            >
                                <ListItemText primary={label} secondary={id} />
                            </ListItemButton>
                        );
                    })}
                </List>
            </DialogContent>
        </Dialog>
    );
}
