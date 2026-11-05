import type { IMenu, IView } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useMemo } from 'react';
import T from '../../../../components/translation/Translation';
import View from '../../../../components/views/View';
import { ViewProvider } from '../../../../components/views/ViewContext';
import useConfiguration from '../../../../utils/useConfiguration';
import { getBundleName, getHid } from '../../../../utils/helper';
import { ScopedSectionActions } from '../../../../ui/section/ScopedSectionActions';

/**
 * @file Live preview of the edited view in the view designer.
 */

/**
 * Live-preview wrapper around the runtime `<View>`. Mounts a scoped
 * `ViewProvider` so it fetches its own data without leaking into the
 * outer page-navigation scope.
 *
 * The host (`ViewDesignerInner`) re-mounts this with a `key` that
 * changes whenever a structural edit lands (e.g. viewType switch) so
 * the ViewProvider's one-shot init re-runs cleanly.
 *
 * Portal containment: the runtime `<View>` publishes toolbar actions
 * via `SectionHeaderActions`, which portals into the nearest
 * `SectionPortalContext` host. Without a local override, that host is
 * the **designer's** `SectionHeader` — so the preview's action buttons
 * would land next to the Save button instead of above the preview
 * table. We override the context with a locally-managed element so the
 * actions stay inside the preview area. Embedded views in dashboards and
 * displays use the same fix (`ScopedSectionActions`).
 */
export function ViewPreview({ view, previewLimit = 20 }: { view: IView; previewLimit?: number }) {
    // The designer keeps `actions` / `rowActions` / `itemActions` as
    // hid-string arrays in flight (that's what `flatten: true` ships at
    // save time). The runtime `<View>` expects populated `IMenu`
    // objects to read `label`, `icon`, `action.link / .edit / .delete`
    // — so before handing the view down, swap each hid in for the
    // matching menu loaded from `/menus`. Unresolved hids drop out
    // rather than crashing `MenuAction.menu.action.delete`.
    const { data: allMenus } = useConfiguration<IMenu[]>('/menus');
    const populatedView = useMemo<IView>(
        () => allMenus ? populateActionMenus(view, allMenus) : view,
        [view, allMenus],
    );

    if (!view.viewType?.table && !view.viewType?.kanban && !view.viewType?.cardList) {
        return (
            <Box sx={{ p: 4 }}>
                <Typography variant="body2" color="text.secondary">
                    <T>Pick a view type to start designing.</T>
                </Typography>
            </Box>
        );
    }
    if (!view.entity) {
        return (
            <Box sx={{ p: 4 }}>
                <Typography variant="body2" color="text.secondary">
                    <T>This view has no entity bound to it.</T>
                </Typography>
            </Box>
        );
    }
    const requestPath = `content/${getBundleName(view.entity.bundle)}/${view.entity.name}`;
    return (
        <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <ScopedSectionActions anchorSx={{ px: 1 }}>
                <ViewProvider
                    configuration={populatedView}
                    requestPath={requestPath}
                    query={{ limit: previewLimit }}
                >
                    {/* `disableActions` was suppressing the rowActions
                        column header + every row's action cell as well,
                        so the user couldn't tell whether actions were
                        wired up. Keep it off — actions render; the
                        outer scope (DataContextProvider in
                        ViewDesignerInner) keeps any navigation
                        contained to the designer's own context. */}
                    <View view={populatedView} />
                </ViewProvider>
            </ScopedSectionActions>
        </Box>
    );
}

/**
 * Walk the view and replace any action entry that's a bare hid string
 * with the matching populated `IMenu` from the loaded `/menus` list.
 * Entries that are already populated objects pass through. Entries
 * pointing at a menu that's been deleted (or hasn't loaded yet) are
 * dropped so the runtime doesn't crash on `menu.action.<arm>` access.
 */
function populateActionMenus(view: IView, allMenus: IMenu[]): IView {
    const byHid = new Map<string, IMenu>();
    for (const m of allMenus) {
        const hid = getHid(m._hid);
        if (hid) byHid.set(hid, m);
    }
    const resolveOne = (entry: unknown): IMenu | undefined => {
        const hid = getHid(entry);
        if (!hid) {
            // Already a populated object — keep as-is when it carries
            // an `action` arm; otherwise drop (can't render safely).
            if (entry && typeof entry === 'object' && 'action' in entry) {
                return entry as IMenu;
            }
            return undefined;
        }
        return byHid.get(hid);
    };
    const resolveList = (list: unknown): IMenu[] | undefined => {
        if (!Array.isArray(list)) return undefined;
        const out: IMenu[] = [];
        for (const entry of list) {
            const m = resolveOne(entry);
            if (m) out.push(m);
        }
        return out;
    };

    const nextActions = resolveList(view.actions);
    const tableRowActions = view.viewType?.table
        ? resolveList((view.viewType.table as { rowActions?: unknown }).rowActions)
        : undefined;
    const kanbanItemActions = view.viewType?.kanban
        ? resolveList((view.viewType.kanban as { itemActions?: unknown }).itemActions)
        : undefined;
    const cardListItemActions = view.viewType?.cardList
        ? resolveList((view.viewType.cardList as { itemActions?: unknown }).itemActions)
        : undefined;

    // Bail out early when nothing actually changed — keeps reference
    // equality for ViewProvider's one-shot init.
    if (
        nextActions === undefined
        && tableRowActions === undefined
        && kanbanItemActions === undefined
        && cardListItemActions === undefined
    ) {
        return view;
    }

    const next: IView = { ...view };
    if (nextActions) next.actions = nextActions as IView['actions'];
    if (view.viewType) {
        next.viewType = { ...view.viewType };
        if (tableRowActions && next.viewType.table) {
            next.viewType.table = { ...next.viewType.table, rowActions: tableRowActions } as IView['viewType']['table'];
        }
        if (kanbanItemActions && next.viewType.kanban) {
            next.viewType.kanban = { ...next.viewType.kanban, itemActions: kanbanItemActions } as IView['viewType']['kanban'];
        }
        if (cardListItemActions && next.viewType.cardList) {
            next.viewType.cardList = { ...next.viewType.cardList, itemActions: cardListItemActions } as IView['viewType']['cardList'];
        }
    }
    return next;
}
