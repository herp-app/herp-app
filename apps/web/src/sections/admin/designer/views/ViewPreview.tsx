import type { IDisplay, IMenu, IView } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useMemo } from 'react';
import T from '../../../../components/translation/Translation';
import View from '../../../../components/views/View';
import { ViewProvider } from '../../../../components/views/ViewContext';
import useConfiguration from '../../../../utils/useConfiguration';
import useBundleDirectory from '../../../../utils/useBundleDirectory';
import { contentPathOf } from '../../../../utils/bundleDirectory';
import { getHid } from '../../../../utils/helper';
import { ScopedSectionActions } from '../../../../ui/section/ScopedSectionActions';

/**
 * @file Live preview of the edited view in the view designer. It renders the runtime view
 * of every view type, also list and detail, in its own scoped provider. The action and
 * display hids of the unsaved view are swapped for their menus and displays. The records load
 * from `content/<bundle name>/<entity>`, so the preview waits for the bundle list.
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
    // A display just picked rides as a hid as well; the runtime draws with its layout.
    const cardDisplayHid = typeof view.viewType?.cardList?.display === 'string' ? view.viewType.cardList.display : '';
    const listDisplayHid = typeof view.viewType?.listDetail?.display === 'string' ? view.viewType.listDetail.display : '';
    const { data: cardDisplay } = useConfiguration<IDisplay>(cardDisplayHid ? `/displays/${cardDisplayHid}` : undefined);
    const { data: listDisplay } = useConfiguration<IDisplay>(listDisplayHid ? `/displays/${listDisplayHid}` : undefined);
    const populatedView = useMemo<IView>(
        () => withPickedDisplays(allMenus ? populateActionMenus(view, allMenus) : view, cardDisplay, listDisplay),
        [view, allMenus, cardDisplay, listDisplay],
    );
    // The entity keeps its bundle as a hid, but records are addressed by the bundle name.
    // The path stays empty until the bundle list is there.
    const { nameOf } = useBundleDirectory();
    const requestPath = useMemo(() => contentPathOf(view.entity, nameOf), [view.entity, nameOf]);

    if (!view.viewType?.table && !view.viewType?.kanban && !view.viewType?.cardList && !view.viewType?.listDetail) {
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
    // Mount the provider only once the path is final, so the list loads once under the bundle name.
    if (!requestPath) return null;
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

/** The card list's and the list + detail view's display swapped in for the hid the designer holds. */
function withPickedDisplays(view: IView, cardDisplay: IDisplay | undefined, listDisplay: IDisplay | undefined): IView {
    const card = view.viewType?.cardList;
    const list = view.viewType?.listDetail;
    const swapCard = !!card && typeof card.display === 'string' && !!cardDisplay;
    const swapList = !!list && typeof list.display === 'string' && !!listDisplay;
    if (!swapCard && !swapList) return view;
    return {
        ...view,
        viewType: {
            ...view.viewType,
            ...(swapCard && card && cardDisplay ? { cardList: { ...card, display: cardDisplay } } : {}),
            ...(swapList && list && listDisplay ? { listDetail: { ...list, display: listDisplay } } : {}),
        },
    };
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
    const listDetailItemActions = view.viewType?.listDetail
        ? resolveList((view.viewType.listDetail as { itemActions?: unknown }).itemActions)
        : undefined;
    // The detail action rides as a hid too; swap in the loaded menu so the pane
    // can read its display / edit link. An unresolved hid stays as it is — the
    // pane then reports it instead of silently falling back to the default display.
    const rawDetailAction: unknown = view.viewType?.listDetail?.detailAction;
    const listDetailAction = typeof rawDetailAction === 'string' && rawDetailAction
        ? byHid.get(rawDetailAction)
        : undefined;

    // Bail out early when nothing actually changed — keeps reference
    // equality for ViewProvider's one-shot init.
    if (
        nextActions === undefined
        && tableRowActions === undefined
        && kanbanItemActions === undefined
        && cardListItemActions === undefined
        && listDetailItemActions === undefined
        && listDetailAction === undefined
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
        if (next.viewType.listDetail && (listDetailItemActions || listDetailAction)) {
            next.viewType.listDetail = {
                ...next.viewType.listDetail,
                ...(listDetailItemActions ? { itemActions: listDetailItemActions } : {}),
                ...(listDetailAction ? { detailAction: listDetailAction } : {}),
            } as IView['viewType']['listDetail'];
        }
    }
    return next;
}
