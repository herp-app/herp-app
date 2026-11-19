import type { IMenu } from 'herp-types';
import { Button, IconButton } from "herp-ui";
import { Box, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import EditIcon from '@mui/icons-material/Edit';
import { useCallback, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import MenuQuickCreate from '../../menus/MenuQuickCreate';
import { SortableList } from '../../_shared/SortableList';
import { getHid } from '../../../../../utils/helper';

export function ActionsList({
    bundle,
    entityHid,
    actions,
    onActionsChange,
    parentMenuHid,
    allMenus,
    title = 'Actions',
    subtitle = 'Toolbar actions shown above the view.',
    suggestedActionKind = 'link',
}: {
    /** Bundle the created action menus belong to. */
    bundle: string;
    /** Entity hid for delete-action targets (the content type the action acts on). */
    entityHid?: string;
    actions: string[];
    onActionsChange: (next: string[]) => void;
    /** Fixed parent menu for created actions; omit to let the dialog pick one
     *  (views pass their nav menu; timelines have none). */
    parentMenuHid?: string;
    allMenus: IMenu[] | undefined;
    /** Override section title — same component is reused for row/item/timeline actions. */
    title?: string;
    subtitle?: string;
    /** Initial action arm selected in the create dialog. */
    suggestedActionKind?: 'link' | 'edit' | 'display';
}) {
    const [createOpen, setCreateOpen] = useState(false);
    // `editingMenu` doubles as the open flag for the edit dialog. The
    // create/edit flows share `MenuQuickCreate` — passing `editMenu`
    // flips it to PUT mode.
    const [editingMenu, setEditingMenu] = useState<IMenu | undefined>(undefined);

    const menuFor = useCallback((hid: string): IMenu | undefined => {
        return allMenus?.find((x) => getHid(x._hid) === hid);
    }, [allMenus]);
    const labelFor = useCallback((hid: string): string => {
        return menuFor(hid)?.label ?? hid;
    }, [menuFor]);

    const handleRemove = (hid: string) => {
        onActionsChange(actions.filter((a) => a !== hid));
    };
    const handleAdd = (hid: string) => {
        if (actions.includes(hid)) return;
        onActionsChange([...actions, hid]);
    };

    // `viewMenuHid` is always set when this component renders — the
    // host (`RootPanel`) gates the whole list on its presence. The Add
    // button stays unconditional now.

    return (
        <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Box>
                    <Typography variant="subtitle2"><T>{title}</T></Typography>
                    <Typography variant="caption" color="text.secondary">
                        <T>{subtitle}</T>
                    </Typography>
                </Box>
                <Button
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={() => setCreateOpen(true)}
                >
                    <T>Add</T>
                </Button>
            </Box>
            {actions.length === 0 && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                    <T>No actions wired up.</T>
                </Typography>
            )}
            {actions.length > 0 && (
                <Stack spacing={0.75} sx={{ mt: 1 }}>
                    <SortableList
                        items={actions}
                        getId={(hid) => hid}
                        onReorder={onActionsChange}
                        renderItem={(hid, _i, dragHandleProps, rowProps) => (
                            <Box
                                ref={rowProps.ref}
                                style={rowProps.style}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 0.5,
                                    px: 1, py: 0.5,
                                    borderRadius: 1,
                                    border: 1,
                                    borderColor: 'divider',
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
                                <Typography variant="body2" sx={{ flexGrow: 1, minWidth: 0 }} noWrap>
                                    {labelFor(hid)}
                                </Typography>
                                <IconButton
                                    size="small"
                                    onClick={() => {
                                        const m = menuFor(hid);
                                        if (m) setEditingMenu(m);
                                    }}
                                    disabled={!menuFor(hid)}
                                    aria-label="edit"
                                >
                                    <EditIcon fontSize="small" />
                                </IconButton>
                                <IconButton size="small" onClick={() => handleRemove(hid)}>
                                    <CloseIcon fontSize="small" />
                                </IconButton>
                            </Box>
                        )}
                    />
                </Stack>
            )}
            <MenuQuickCreate
                open={createOpen}
                onClose={() => setCreateOpen(false)}
                // `linkHid` seeds the picker only; in target-editable mode the
                // user picks a real target (Form / Display / Delete / …).
                linkHid=""
                actionKind={suggestedActionKind}
                bundle={bundle}
                suggestedIcon="play_arrow"
                defaultHiddenInLeftSidebar={true}
                // Omitted parent → the dialog shows a parent picker (timelines);
                // views pass their nav menu so actions stay children of it.
                lockedParent={parentMenuHid}
                targetEditable
                allowExisting
                // Without a parent menu to attach a new action to (e.g. an
                // embedded sub-table view that has no nav menu), creation is
                // impossible — restrict to reusing an existing action.
                existingOnly={!parentMenuHid}
                // Delete actions target an Entity (the content type acted on).
                deleteEntityHid={entityHid || undefined}
                onCreated={(newHid) => {
                    if (newHid) handleAdd(newHid);
                }}
            />
            {editingMenu && (
                <MenuQuickCreate
                    open={true}
                    onClose={() => setEditingMenu(undefined)}
                    // In edit mode `editMenu` overrides linkHid /
                    // actionKind / suggestions — pass placeholders for
                    // the rest.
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
