import type { IEntity, IValues } from 'herp-types';
import { Button, Text } from "herp-ui";
import {
    Box,
    Chip,
    List,
    ListItemButton,
    ListItemText,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
} from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import { useEffect, useMemo, useState } from 'react';
import useContent from '../../../../utils/useContent';
import useContentById from '../../../../utils/useContentById';
import { Modal } from '../../../../app/modal/Modal';
import { getLabel } from '../../../../utils/helper';
import useBundleDirectory from '../../../../utils/useBundleDirectory';
import { contentPathOf } from '../../../../utils/bundleDirectory';
import {
    useDisplayPreview,
    useDisplayPreviewActions,
    type DisplayPreviewMode,
} from './DisplayPreviewContext';
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Header controls of the display designer preview: the structure / preview toggle and the
 * content picker. The picker lists the entity's records under the bundle name.
 */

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
 * Modal listing all contents for an entity. Loads `/content/<bundle name>/<entity>`
 * and renders a searchable list. Clicking an entry passes its `_hid` to
 * `onSelect` and closes. It asks for nothing until the bundle list is there.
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
    // The entity keeps its bundle as a hid, but records are addressed by the bundle name.
    const { ready, nameOf } = useBundleDirectory();
    const bundleName = useMemo<string>(() => nameOf(entity.bundle) ?? '', [nameOf, entity.bundle]);
    const path = useMemo<string | undefined>(() => {
        const contentPath = contentPathOf({ bundle: entity.bundle, name: entity.name }, nameOf);
        return contentPath ? `/${contentPath}` : undefined;
    }, [nameOf, entity.bundle, entity.name]);

    const { data: list, isFetching: listFetching } = useContent<IValues>(open ? path : undefined);
    // Without the bundle list there is no path yet, which still counts as loading.
    const isFetching = listFetching || !ready;
    const visible = useMemo<IValues[]>(() => {
        const arr = list?.data ?? [];
        if (!search) return arr;
        const s = search.toLowerCase();
        return arr.filter((c) => getLabel(c).toLowerCase().includes(s));
    }, [list, search]);

    return (
        <Modal open={open} label="Pick preview content" size="sm" onApply={onClose} onClose={onClose}>
            <Box sx={{ p: 2 }}>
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
                    <Text className={u.p1} variant="body2" color="muted">
                        Loading…
                    </Text>
                )}
                {!isFetching && visible.length === 0 && (
                    <Text className={u.p1} variant="body2" color="muted">
                        {search ? 'No matching content.' : `No content for ${bundleName}/${entity.name} yet.`}
                    </Text>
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
            </Box>
        </Modal>
    );
}
