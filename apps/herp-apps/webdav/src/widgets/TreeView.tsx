import { useMemo, useState, type CSSProperties, type MouseEvent } from "react";
import { Button, Icon, IconButton, Menu, MenuItem, Stack, Text } from "herp-ui";
import { useT } from "herp-widget";
import { mountChildPlaceOf, mountNodeAt, mountNodeKindOf, mountNodeTitle, type IMountProblem, type MountNodeKind, type UnnamedTitle } from "../mounts/mountTree.js";
import type { IMountChild } from "../types.js";
import { KIND_INFO } from "./kinds.js";
import {
    addMountNode,
    allowedChildKinds,
    canPasteAt,
    keysAfterMove,
    keysAfterRemove,
    moveMountNode,
    newMountNode,
    parentKeysOf,
    pathKey,
    removeMountNode,
} from "./treeOps.js";
import styles from "./MountTree.module.css";

/**
 * @file The tree of the folder editor: one row per folder, indented by its depth, with its kind and a
 * mark when it has a problem. A folder with subfolders opens and closes with its arrow; "Expand all"
 * and "Collapse all" do it for every folder. A closed folder is marked when a folder below it has a
 * problem. A click chooses a folder; the chosen one gets the actions add below, paste below, copy,
 * move up and down, and remove. "Add folder" and "Add below" offer only the kinds that work in that
 * place, and "Paste" and "Paste below" show only where the copied folder's kind works. Every change
 * hands the new tree to the widget, which writes it as the value; the open folders move along.
 */

interface IRow {
    node: IMountChild;
    path: Array<number>;
    depth: number;
}

/** The folders that are shown, in order, each with its path and depth: below an open folder only. */
function rowsOf(nodes: ReadonlyArray<IMountChild>, open: ReadonlySet<string>, parentPath: Array<number> = []): Array<IRow> {
    return nodes.flatMap((node, index) => {
        const path = [...parentPath, index];
        const below = node.children && open.has(pathKey(path)) ? rowsOf(node.children, open, path) : [];
        return [{ node, path, depth: parentPath.length }, ...below];
    });
}

const samePath = (a: ReadonlyArray<number> | null, b: ReadonlyArray<number>): boolean =>
    !!a && a.length === b.length && a.every((index, position) => index === b[position]);

export interface ITreeViewProps {
    mounts: ReadonlyArray<IMountChild>;
    problems: ReadonlyArray<IMountProblem>;
    selected: Array<number> | null;
    /** The keys of the open folders. */
    open: ReadonlySet<string>;
    unnamed: UnnamedTitle;
    /** The copied folder, with what is below it; the widget keeps it. */
    copied: IMountChild | null;
    onCopy: (node: IMountChild) => void;
    /** Chooses a folder; the widget opens the folders above it. */
    onSelect: (path: Array<number> | null) => void;
    onOpenChange: (open: ReadonlySet<string>) => void;
    onChange: (mounts: ReadonlyArray<IMountChild>) => void;
}

export default function TreeView({ mounts, problems, selected, open, unnamed, copied, onCopy, onSelect, onOpenChange, onChange }: ITreeViewProps) {
    const t = useT();
    const [menu, setMenu] = useState<{ anchor: Element; parentPath: Array<number> } | null>(null);
    const rows = useMemo(() => rowsOf(mounts, open), [mounts, open]);
    const parents = useMemo(() => parentKeysOf(mounts), [mounts]);
    const problemKeys = useMemo(() => problems.map((problem) => pathKey(problem.path)), [problems]);

    const openMenu = (event: MouseEvent<HTMLElement>, parentPath: Array<number>) => {
        event.stopPropagation();
        setMenu({ anchor: event.currentTarget, parentPath });
    };
    const toggle = (event: MouseEvent<HTMLElement>, key: string) => {
        event.stopPropagation();
        const next = new Set(open);
        if (!next.delete(key)) next.add(key);
        onOpenChange(next);
    };
    const insert = (parentPath: Array<number>, node: IMountChild) => {
        const added = addMountNode(mounts, parentPath, node);
        onSelect(added.path);
        onChange(added.mounts);
    };
    const add = (kind: MountNodeKind) => {
        if (!menu) return;
        setMenu(null);
        insert(menu.parentPath, newMountNode(kind, mountChildPlaceOf(mounts, menu.parentPath)));
    };
    const paste = (event: MouseEvent<HTMLElement>, parentPath: Array<number>) => {
        event.stopPropagation();
        if (copied) insert(parentPath, copied);
    };
    const copy = (event: MouseEvent<HTMLElement>, node: IMountChild) => {
        event.stopPropagation();
        onCopy(node);
    };
    const move = (event: MouseEvent<HTMLElement>, path: Array<number>, delta: -1 | 1) => {
        event.stopPropagation();
        const moved = moveMountNode(mounts, path, delta);
        if (moved.mounts === mounts) return;
        onOpenChange(keysAfterMove(open, path, delta));
        onSelect(moved.path);
        onChange(moved.mounts);
    };
    const remove = (event: MouseEvent<HTMLElement>, path: Array<number>) => {
        event.stopPropagation();
        onOpenChange(keysAfterRemove(open, path));
        onSelect(null);
        onChange(removeMountNode(mounts, path));
    };

    return (
        <Stack spacing={1}>
            <div className={styles.buttons}>
                <Button variant="outlined" size="small" startIcon={<Icon name="create_new_folder" size="md" />} onClick={(event) => openMenu(event, [])}>
                    {t("Add folder")}
                </Button>
                {copied && canPasteAt(mounts, [], copied) && (
                    <Button variant="outlined" size="small" startIcon={<Icon name="content_paste" size="md" />} onClick={(event) => paste(event, [])}>
                        {t("Paste")}
                    </Button>
                )}
                {parents.size > 0 && (
                    <>
                        <Button variant="text" size="small" startIcon={<Icon name="unfold_more" size="md" />} onClick={() => onOpenChange(parents)}>
                            {t("Expand all")}
                        </Button>
                        <Button variant="text" size="small" startIcon={<Icon name="unfold_less" size="md" />} onClick={() => onOpenChange(new Set())}>
                            {t("Collapse all")}
                        </Button>
                    </>
                )}
            </div>
            {rows.length === 0 && <Text variant="body" color="muted">{t("No folders yet. File managers see an empty drive.")}</Text>}
            <div className={styles.tree}>
                {rows.map(({ node, path, depth }) => {
                    const key = pathKey(path);
                    const kind = mountNodeKindOf(node);
                    const isSelected = samePath(selected, path);
                    const isOpen = open.has(key);
                    const hasChildren = parents.has(key);
                    const siblings = (path.length === 1 ? mounts : mountNodeAt(mounts, path.slice(0, -1))?.children ?? []).length;
                    const index = path[path.length - 1];
                    const ownProblem = problemKeys.includes(key);
                    const problemBelow = !isOpen && problemKeys.some((problem) => problem.startsWith(`${key}.`));
                    return (
                        <div
                            key={key}
                            className={styles.row}
                            data-selected={isSelected ? "" : undefined}
                            style={{ "--depth": depth } as CSSProperties}
                            onClick={() => onSelect(path)}
                        >
                            {hasChildren
                                ? (
                                    <IconButton size="small" aria-label={isOpen ? t("Collapse") : t("Expand")} onClick={(event) => toggle(event, key)}>
                                        <Icon name={isOpen ? "expand_more" : "chevron_right"} size="md" />
                                    </IconButton>
                                )
                                : <span className={styles.chevronSpace} />}
                            <Icon name={KIND_INFO[kind].icon} size="md" className={styles.kindIcon} />
                            <span className={styles.title}><Text variant="body" noWrap>{mountNodeTitle(node, unnamed)}</Text></span>
                            <Text variant="caption" color="muted" noWrap>{t(KIND_INFO[kind].label)}</Text>
                            {ownProblem && <Icon name="warning_amber" size="md" className={styles.problem} label={t("This folder has a problem")} />}
                            {problemBelow && <Icon name="warning_amber" size="md" className={styles.problem} label={t("A folder below has a problem")} />}
                            {isSelected && (
                                <span className={styles.actions}>
                                    {allowedChildKinds(mounts, path).length > 0 && (
                                        <IconButton size="small" aria-label={t("Add below")} title={t("Add below")} onClick={(event) => openMenu(event, path)}>
                                            <Icon name="add" size="md" />
                                        </IconButton>
                                    )}
                                    {copied && canPasteAt(mounts, path, copied) && (
                                        <IconButton size="small" aria-label={t("Paste below")} title={t("Paste below")} onClick={(event) => paste(event, path)}>
                                            <Icon name="content_paste" size="md" />
                                        </IconButton>
                                    )}
                                    <IconButton size="small" aria-label={t("Copy")} title={t("Copy with everything below")} onClick={(event) => copy(event, node)}>
                                        <Icon name="content_copy" size="md" />
                                    </IconButton>
                                    <IconButton size="small" aria-label={t("Move up")} title={t("Move up")} disabled={index === 0} onClick={(event) => move(event, path, -1)}>
                                        <Icon name="arrow_upward" size="md" />
                                    </IconButton>
                                    <IconButton size="small" aria-label={t("Move down")} title={t("Move down")} disabled={index >= siblings - 1} onClick={(event) => move(event, path, 1)}>
                                        <Icon name="arrow_downward" size="md" />
                                    </IconButton>
                                    <IconButton size="small" color="error" aria-label={t("Remove")} title={t("Remove with everything below")} onClick={(event) => remove(event, path)}>
                                        <Icon name="delete_outline" size="md" />
                                    </IconButton>
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>
            <Menu open={!!menu} anchorEl={menu?.anchor ?? null} onClose={() => setMenu(null)}>
                {(menu ? allowedChildKinds(mounts, menu.parentPath) : []).map((kind) => (
                    <MenuItem key={kind} label={t(KIND_INFO[kind].label)} onClick={() => add(kind)}>
                        <Icon name={KIND_INFO[kind].icon} size="md" />
                        <span>{t(KIND_INFO[kind].label)}</span>
                    </MenuItem>
                ))}
            </Menu>
        </Stack>
    );
}
