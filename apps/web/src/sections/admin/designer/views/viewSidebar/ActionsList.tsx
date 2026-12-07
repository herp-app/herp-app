import type { IMenu } from 'herp-types';
import { Button, Icon, IconButton, Text } from "herp-ui";
import { useCallback, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import MenuQuickCreate from '../../menus/MenuQuickCreate';
import { SortableList } from '../../_shared/SortableList';
import { getHid } from '../../../../../utils/helper';
import u from "../../../../../ui/layout/utils.module.css";
import panel from '../../_shared/panel/DesignerPanel.module.css';

/**
 * @file Sortable list of action menus (view toolbar, row, item and timeline actions) with create
 * and edit through MenuQuickCreate. Built on herp-ui (handover 10.10).
 */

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
        <div>
            <div className={panel.spaceBetween}>
                <div>
                    <Text variant="subtitle2"><T>{title}</T></Text>
                    <Text variant="caption" color="muted">
                        <T>{subtitle}</T>
                    </Text>
                </div>
                <Button
                    size="small"
                    startIcon={<Icon name="add" size="md" />}
                    onClick={() => setCreateOpen(true)}
                >
                    <T>Add</T>
                </Button>
            </div>
            {actions.length === 0 && (
                <Text className={`${u.block} ${u.mt1}`} variant="caption" color="muted">
                    <T>No actions wired up.</T>
                </Text>
            )}
            {actions.length > 0 && (
                <div className={panel.sortableList}>
                    <SortableList
                        items={actions}
                        getId={(hid) => hid}
                        onReorder={onActionsChange}
                        renderItem={(hid, _i, dragHandleProps, rowProps) => (
                            <div ref={rowProps.ref} style={rowProps.style} className={panel.boxedRow}>
                                <span {...dragHandleProps} className={panel.dragHandle}>
                                    <Icon name="drag_indicator" size="md" />
                                </span>
                                <Text className={`${u.grow} ${u.minW0}`} variant="body2" noWrap>
                                    {labelFor(hid)}
                                </Text>
                                <IconButton
                                    size="small"
                                    onClick={() => {
                                        const m = menuFor(hid);
                                        if (m) setEditingMenu(m);
                                    }}
                                    disabled={!menuFor(hid)}
                                    aria-label="edit"
                                >
                                    <Icon name="edit" size="md" />
                                </IconButton>
                                <IconButton size="small" aria-label="remove" onClick={() => handleRemove(hid)}>
                                    <Icon name="close" size="md" />
                                </IconButton>
                            </div>
                        )}
                    />
                </div>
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
        </div>
    );
}
