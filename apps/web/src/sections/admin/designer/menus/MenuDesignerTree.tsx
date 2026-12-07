import type { IMenu } from 'herp-types';
import { List, Text } from "herp-ui";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    SortableContext,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useDndContext } from '@dnd-kit/core';
import { useMenuDesignerState } from './MenuDesignerContext';
import { type IMenuTreeNode, getMenuTree, getDescendantIds, flattenTree } from './menuTreeUtils';
import MenuDesignerTreeItem from './MenuDesignerTreeItem';
import T from '../../../../components/translation/Translation';
import styles from './MenuDesignerLists.module.css';

/**
 * @file The menu tree of the selected persona in the menu designer: a flat kit List whose rows are
 * indented by depth (handover 10.10), sortable by drag and drop, with expandable branches.
 */

type Props = {
    personaPrimaryMenu: string;
};

/** Collect IDs of nodes with children at depth < maxDepth */
function getInitialExpandedIds(nodes: IMenuTreeNode[], maxDepth: number, depth: number = 0): Set<string> {
    const result = new Set<string>();
    for (const node of nodes) {
        if (node.children.length > 0 && depth < maxDepth) {
            result.add(node.menu._hid);
            for (const id of getInitialExpandedIds(node.children, maxDepth, depth + 1)) {
                result.add(id);
            }
        }
    }
    return result;
}

/** Collect visible menu IDs respecting expand and drag-collapse state */
function getVisibleIds(nodes: IMenuTreeNode[], expandedIds: Set<string>, dragCollapsedIds: Set<string>): string[] {
    const result: string[] = [];
    for (const node of nodes) {
        if (dragCollapsedIds.has(node.menu._hid)) continue;
        result.push(node.menu._hid);
        if (node.children.length > 0 && expandedIds.has(node.menu._hid)) {
            result.push(...getVisibleIds(node.children, expandedIds, dragCollapsedIds));
        }
    }
    return result;
}

export default function MenuDesignerTree({ personaPrimaryMenu }: Props) {
    const { menus } = useMenuDesignerState();
    const { active } = useDndContext();

    const tree = getMenuTree(menus, personaPrimaryMenu, false);
    const flatMenus = flattenTree(tree);

    // All depths expanded by default
    const [expandedIds, setExpandedIds] = useState<Set<string>>(() =>
        getInitialExpandedIds(tree, Infinity),
    );

    const toggleExpanded = useCallback((menuId: string) => {
        setExpandedIds(prev => {
            const next = new Set(prev);
            if (next.has(menuId)) {
                next.delete(menuId);
            } else {
                next.add(menuId);
            }
            return next;
        });
    }, []);

    // Auto-expand parent when a menu is moved to a new parent (e.g. dropped into collapsed node)
    const prevParentMapRef = useRef<Map<string, string>>(new Map());
    useEffect(() => {
        const parentsToExpand: string[] = [];
        for (const menu of menus) {
            if (!menu.hiddenInLeftSidebar && menu.parent) {
                const prevParent = prevParentMapRef.current.get(menu._hid);
                if (prevParent !== undefined && prevParent !== menu.parent) {
                    parentsToExpand.push(menu.parent);
                }
            }
        }
        const newMap = new Map<string, string>();
        for (const menu of menus) {
            if (menu.parent) newMap.set(menu._hid, menu.parent);
        }
        prevParentMapRef.current = newMap;

        if (parentsToExpand.length > 0) {
            setExpandedIds(prev => {
                const next = new Set(prev);
                for (const id of parentsToExpand) next.add(id);
                return next;
            });
        }
    }, [menus]);

    // When dragging, collapse descendants of the dragged item to prevent parent loops
    const activeId = active ? String(active.id) : null;
    const dragCollapsedIds = useMemo(() => {
        if (!activeId) return new Set<string>();
        return new Set(getDescendantIds(menus, activeId));
    }, [activeId, menus]);

    const renderItems = (items: IMenuTreeNode[], depth: number = 0): React.ReactNode => {
        return items
            .filter(node => !dragCollapsedIds.has(node.menu._hid))
            .map(node => {
                const hasChildren = node.children.length > 0;
                const isExpanded = expandedIds.has(node.menu._hid);

                return (
                    <Fragment key={node.menu._hid}>
                        <MenuDesignerTreeItem
                            menu={node.menu}
                            depth={depth}
                            hasChildren={hasChildren}
                            isExpanded={isExpanded}
                            onToggleExpand={() => toggleExpanded(node.menu._hid)}
                        />
                        {hasChildren && isExpanded && renderItems(node.children, depth + 1)}
                    </Fragment>
                );
            });
    };

    if (flatMenus.length === 0) {
        return (
            <div className={styles.treeEmpty}>
                <Text variant="body2" color="muted">
                    <T>No menu items. Drag a new item from the bottom bar to add one.</T>
                </Text>
            </div>
        );
    }

    const sortableIds = getVisibleIds(tree, expandedIds, dragCollapsedIds);

    return (
        <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
            <List dense disablePadding>
                {renderItems(tree)}
            </List>
        </SortableContext>
    );
}
