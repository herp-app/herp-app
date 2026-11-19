import type { IMenu } from 'herp-types';
import { Button, IconButton, Text } from "herp-ui";
import { Box, Chip, Stack, Switch, Tooltip } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import EditIcon from '@mui/icons-material/Edit';
import { useCallback, useMemo, useState } from 'react';
import T from '../../../../components/translation/Translation';
import MenuQuickCreate from '../menus/MenuQuickCreate';
import { SortableList } from '../_shared/SortableList';
import { getHid } from '../../../../utils/helper';
import u from "../../../../ui/layout/utils.module.css";

const BUILTINS = ['save', 'saveBack'] as const;
type BuiltinToken = typeof BUILTINS[number];
const BUILTIN_LABEL: Record<BuiltinToken, string> = { save: 'Save', saveBack: 'Save & Back' };

function isBuiltin(token: string): token is BuiltinToken {
    return token === 'save' || token === 'saveBack';
}

/**
 * Header-action editor for a Form. Like the view `ActionsList` but the two
 * built-in save buttons participate in the same sortable list: they are
 * always available (standard) yet reorderable and individually toggleable.
 *
 * Persistence is split across two form fields:
 *   - `actions`      — the custom navigation action menu hids.
 *   - `actionLayout` — ordered tokens ("save" | "saveBack" | <menu hid>)
 *     driving render order + built-in visibility. A built-in absent from
 *     the layout is hidden; reordering rewrites the token order.
 */
export function FormActionsList({
    bundle, entityHid, actions, actionLayout, onActionsChange, onActionLayoutChange,
    parentMenuHid, allMenus,
}: {
    bundle: string;
    entityHid?: string;
    /** Custom action menu hids. */
    actions: string[];
    /** Ordered render tokens. Empty ⇒ default order (both built-ins, then actions). */
    actionLayout: string[];
    onActionsChange: (next: string[]) => void;
    onActionLayoutChange: (next: string[]) => void;
    parentMenuHid?: string;
    allMenus: IMenu[] | undefined;
}) {
    const [createOpen, setCreateOpen] = useState(false);
    const [editingMenu, setEditingMenu] = useState<IMenu | undefined>(undefined);

    const menuFor = useCallback((hid: string): IMenu | undefined => {
        return allMenus?.find((x) => getHid(x._hid) === hid);
    }, [allMenus]);
    const labelFor = useCallback((hid: string): string => {
        return menuFor(hid)?.label ?? hid;
    }, [menuFor]);

    // Effective render order: explicit layout, or the default (both built-ins
    // then the custom actions). Custom actions missing from an explicit layout
    // (e.g. just added) are appended so they never silently disappear.
    const finalLayout = useMemo<string[]>(() => {
        const base = actionLayout.length > 0 ? actionLayout : ['save', 'saveBack', ...actions];
        return [...base, ...actions.filter((h) => !base.includes(h))];
    }, [actionLayout, actions]);

    const hiddenBuiltins = useMemo<BuiltinToken[]>(
        () => BUILTINS.filter((b) => !finalLayout.includes(b)),
        [finalLayout],
    );

    const handleReorder = (next: string[]) => onActionLayoutChange(next);

    const hideBuiltin = (token: BuiltinToken) => {
        onActionLayoutChange(finalLayout.filter((t) => t !== token));
    };
    const showBuiltin = (token: BuiltinToken) => {
        onActionLayoutChange([...finalLayout, token]);
    };
    const removeCustom = (hid: string) => {
        onActionsChange(actions.filter((a) => a !== hid));
        onActionLayoutChange(finalLayout.filter((t) => t !== hid));
    };
    const addCustom = (hid: string) => {
        if (!actions.includes(hid)) onActionsChange([...actions, hid]);
        if (!finalLayout.includes(hid)) onActionLayoutChange([...finalLayout, hid]);
    };

    return (
        <Box sx={{ mt: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Box>
                    <Text variant="subtitle2"><T>Header actions</T></Text>
                    <Text variant="caption" color="muted">
                        <T>Buttons in the form's section header. Drag to reorder; toggle the built-in save buttons.</T>
                    </Text>
                </Box>
                <Button size="small" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}>
                    <T>Add</T>
                </Button>
            </Box>

            <Stack spacing={0.75} sx={{ mt: 1 }}>
                <SortableList
                    items={finalLayout}
                    getId={(token) => token}
                    onReorder={handleReorder}
                    renderItem={(token, _i, dragHandleProps, rowProps) => (
                        <Box
                            ref={rowProps.ref}
                            style={rowProps.style}
                            sx={{
                                display: 'flex', alignItems: 'center', gap: 0.5,
                                px: 1, py: 0.5, borderRadius: 1, border: 1,
                                borderColor: 'divider', bgcolor: 'background.paper',
                            }}
                        >
                            <Box
                                component="span"
                                {...dragHandleProps}
                                sx={{
                                    display: 'flex', alignItems: 'center', color: 'text.secondary',
                                    cursor: 'grab', '&:active': { cursor: 'grabbing' },
                                }}
                            >
                                <DragIndicatorIcon fontSize="small" />
                            </Box>
                            <Text className={`${u.grow} ${u.minW0}`} variant="body2" noWrap>
                                {isBuiltin(token) ? <T>{BUILTIN_LABEL[token]}</T> : labelFor(token)}
                            </Text>
                            {isBuiltin(token) ? (
                                <>
                                    <Chip size="small" variant="outlined" label={<T>Built-in</T>} sx={{ mr: 0.5 }} />
                                    <Tooltip title={<T>Hide this button</T>}>
                                        <Switch
                                            size="small"
                                            checked
                                            onChange={() => hideBuiltin(token)}
                                        />
                                    </Tooltip>
                                </>
                            ) : (
                                <>
                                    <IconButton
                                        size="small"
                                        onClick={() => { const m = menuFor(token); if (m) setEditingMenu(m); }}
                                        disabled={!menuFor(token)}
                                        aria-label="edit"
                                    >
                                        <EditIcon fontSize="small" />
                                    </IconButton>
                                    <IconButton size="small" onClick={() => removeCustom(token)}>
                                        <CloseIcon fontSize="small" />
                                    </IconButton>
                                </>
                            )}
                        </Box>
                    )}
                />
            </Stack>

            {hiddenBuiltins.length > 0 && (
                <Box sx={{ mt: 1, display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                    {hiddenBuiltins.map((token) => (
                        <Button
                            key={token}
                            size="small"
                            variant="outlined"
                            startIcon={<AddIcon />}
                            onClick={() => showBuiltin(token)}
                        >
                            <T>{BUILTIN_LABEL[token]}</T>
                        </Button>
                    ))}
                </Box>
            )}

            <MenuQuickCreate
                open={createOpen}
                onClose={() => setCreateOpen(false)}
                linkHid=""
                actionKind="display"
                bundle={bundle}
                suggestedIcon="play_arrow"
                defaultHiddenInLeftSidebar={true}
                lockedParent={parentMenuHid}
                targetEditable
                allowExisting
                deleteEntityHid={entityHid || undefined}
                onCreated={(newHid) => { if (newHid) addCustom(newHid); }}
            />
            {editingMenu && (
                <MenuQuickCreate
                    open={true}
                    onClose={() => setEditingMenu(undefined)}
                    linkHid=""
                    bundle={bundle}
                    targetEditable
                    deleteEntityHid={entityHid || undefined}
                    editMenu={editingMenu}
                />
            )}
        </Box>
    );
}
