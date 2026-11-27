import type { IDisplay, IEntity, IField, IForm, IMenu, IView, ViewTypeKey } from 'herp-types';
import { Text } from "herp-ui";
import { Box } from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';
import T from '../../../../components/translation/Translation';
import View from '../../../../components/views/View';
import { ViewProvider } from '../../../../components/views/ViewContext';
import useConfiguration from '../../../../utils/useConfiguration';
import useBundleDirectory from '../../../../utils/useBundleDirectory';
import { contentPathOf } from '../../../../utils/bundleDirectory';
import { getHid } from '../../../../utils/helper';
import { ScopedSectionActions } from '../../../../ui/section/ScopedSectionActions';
import {
    designerViewTypeKeyOf,
    viewTypePreviewSwaps,
    type IViewTypePreviewStep,
    type IViewTypePreviewSwap,
} from './viewTypeDesigner';

/**
 * @file Live preview of the edited view in the view designer. It renders the runtime view
 * of every view type in its own scoped provider. The action and display hids of the unsaved
 * view are swapped for their menus and displays. Which hids a view type has is in its entry of
 * the view type registry (viewTypeDesigner.ts). A hid can be on the top level of the view type
 * or inside a list or an object of it. An entity hid (the limit entity of a planner capacity) is
 * swapped for the loaded entity. A field hid is swapped for the field object of the view entity or
 * of an entity of the view type, so a field the designer did not save yet needs no request.
 * An edit form hid is swapped for the loaded form, because the planner and the calendar show their
 * record rail only with a loaded form.
 * The records load from `content/<bundle name>/<entity>`, so the preview waits for the bundle list.
 * The runtime view is read only (decision 23): it shows its actions, but a calendar or a planner
 * does not drag, resize or create, so the preview never changes real records.
 */

// The hids the preview swaps, over all view types. The registry marks them with swapInPreview.
const MENU_SWAPS = viewTypePreviewSwaps('menu');
const DISPLAY_SWAPS = viewTypePreviewSwaps('display');
// A display that is not inside a list is one hid at most. One fixed hook loads it.
const SINGLE_DISPLAY_SWAPS = DISPLAY_SWAPS.filter((swap) => !isInList(swap));
// Displays inside a list are any number of hids. A loader component loads each of them.
const LISTED_DISPLAY_SWAPS = DISPLAY_SWAPS.filter(isInList);
// Entities are loaded by a loader component each, fields are taken from the entities.
const ENTITY_SWAPS = viewTypePreviewSwaps('entity');
const FIELD_SWAPS = viewTypePreviewSwaps('field');
// Forms are loaded by a loader component each, like the entities.
const FORM_SWAPS = viewTypePreviewSwaps('form');

/** The configuration of one view type of the view, to read a key by its name. */
function typeConfigOf(view: IView, swap: IViewTypePreviewSwap): Record<string, unknown> | undefined {
    return view.viewType?.[swap.viewType] as Record<string, unknown> | undefined;
}

/** The keys from the configuration of the view type down to the hid. The last one holds the hid. */
function stepsOf(swap: IViewTypePreviewSwap): IViewTypePreviewStep[] {
    return [...swap.parents, { key: swap.key, list: swap.list }];
}

/** True when the place of the swap can hold more than one hid. */
function isInList(swap: IViewTypePreviewSwap): boolean {
    return swap.list || swap.parents.some((parent) => parent.list);
}

/** Returns the values at the end of the steps. A list on the way gives one value per entry. */
function valuesAt(holder: unknown, steps: IViewTypePreviewStep[]): unknown[] {
    if (!holder || typeof holder !== 'object' || Array.isArray(holder)) return [];
    const [step, ...rest] = steps;
    const value = (holder as Record<string, unknown>)[step.key];
    const entries = step.list ? (Array.isArray(value) ? value : []) : [value];
    return rest.length === 0 ? entries : entries.flatMap((entry) => valuesAt(entry, rest));
}

/** The hids the view holds at the place of a swap. A document that is an object is left out. */
function hidsAt(view: IView, swap: IViewTypePreviewSwap): string[] {
    return valuesAt(typeConfigOf(view, swap), stepsOf(swap))
        .filter((value): value is string => typeof value === 'string' && value !== '');
}

/** The entities the view type holds as objects at the place of a swap. */
function entityObjectsAt(view: IView, swap: IViewTypePreviewSwap): IEntity[] {
    return valuesAt(typeConfigOf(view, swap), stepsOf(swap))
        .filter((value): value is IEntity => !!value && typeof value === 'object' && !Array.isArray(value));
}

/** The fields of the entities by their hid. */
function fieldsByHid(entities: Array<IEntity | undefined>): Map<string, IField> {
    const fields = new Map<string, IField>();
    for (const entity of entities) {
        const entityFields = entity?.fields && typeof entity.fields === 'object' ? Object.values(entity.fields) : [];
        for (const field of entityFields) {
            const hid = getHid(field);
            if (hid) fields.set(hid, field as IField);
        }
    }
    return fields;
}

/** Changes every entry of a list. It gives back the same list when no entry changed. */
function changeEntries(list: unknown[], change: (entry: unknown) => unknown): unknown[] {
    const next = list.map(change);
    return next.some((entry, index) => entry !== list[index]) ? next : list;
}

/**
 * Returns the holder with the value at the end of the steps changed. A list on the way is changed
 * in every entry. When the last step is a list, `change` gets the whole list.
 * It gives back the same holder when nothing changed, and it never changes the holder itself.
 */
function changeAt<T>(holder: T, steps: IViewTypePreviewStep[], change: (value: unknown, list: boolean) => unknown): T {
    if (!holder || typeof holder !== 'object' || Array.isArray(holder)) return holder;
    const record = holder as Record<string, unknown>;
    const [step, ...rest] = steps;
    const value = record[step.key];
    let next = value;
    if (rest.length === 0) {
        next = change(value, step.list);
    } else if (!step.list) {
        next = changeAt(value, rest, change);
    } else if (Array.isArray(value)) {
        next = changeEntries(value, (entry) => changeAt(entry, rest, change));
    }
    return next === value ? holder : { ...record, [step.key]: next } as T;
}

/**
 * Loads one display that sits inside a list of the view type and hands it up. It draws nothing.
 * A list holds any number of displays and a hook can not run in a loop of changing length.
 * So every display gets its own component with its own hook.
 */
function PreviewDisplayLoader({ hid, onLoaded }: { hid: string; onLoaded: (hid: string, display: IDisplay) => void }) {
    const { data: display } = useConfiguration<IDisplay>(`/displays/${hid}`);
    useEffect(() => {
        if (display) onLoaded(hid, display);
    }, [hid, display, onLoaded]);
    return null;
}

/** Loads one entity of the view type by its hid and hands it up. It draws nothing. */
function PreviewEntityLoader({ hid, onLoaded }: { hid: string; onLoaded: (hid: string, entity: IEntity) => void }) {
    const { data: entity } = useConfiguration<IEntity>(`/entities/${hid}`);
    useEffect(() => {
        if (entity) onLoaded(hid, entity);
    }, [hid, entity, onLoaded]);
    return null;
}

/** Loads one form of the view type by its hid and hands it up. It draws nothing. */
function PreviewFormLoader({ hid, onLoaded }: { hid: string; onLoaded: (hid: string, form: IForm) => void }) {
    const { data: form } = useConfiguration<IForm>(`/forms/${hid}`);
    useEffect(() => {
        if (form) onLoaded(hid, form);
    }, [hid, form, onLoaded]);
    return null;
}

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
    // SINGLE_DISPLAY_SWAPS never changes, so the hooks run in the same order on every render.
    const singleDisplays = SINGLE_DISPLAY_SWAPS.map((swap) => {
        const [displayHid] = hidsAt(view, swap);
        return useConfiguration<IDisplay>(displayHid ? `/displays/${displayHid}` : undefined).data;
    });
    // The displays inside lists, by their hid. The loaders at the end of this component fill it.
    const [listedDisplays, setListedDisplays] = useState<Record<string, IDisplay>>({});
    const listedDisplayHids = useMemo(
        () => [...new Set(LISTED_DISPLAY_SWAPS.flatMap((swap) => hidsAt(view, swap)))],
        [view],
    );
    const handleDisplayLoaded = useCallback((hid: string, display: IDisplay) => {
        setListedDisplays((loaded) => (loaded[hid] === display ? loaded : { ...loaded, [hid]: display }));
    }, []);
    // The entities of the view type by their hid. The loaders at the end of this component fill it.
    const [loadedEntities, setLoadedEntities] = useState<Record<string, IEntity>>({});
    const entityHids = useMemo(
        () => [...new Set(ENTITY_SWAPS.flatMap((swap) => hidsAt(view, swap)))],
        [view],
    );
    const handleEntityLoaded = useCallback((hid: string, entity: IEntity) => {
        setLoadedEntities((loaded) => (loaded[hid] === entity ? loaded : { ...loaded, [hid]: entity }));
    }, []);
    // The forms of the view type by their hid. The loaders at the end of this component fill it.
    const [loadedForms, setLoadedForms] = useState<Record<string, IForm>>({});
    const formHids = useMemo(
        () => [...new Set(FORM_SWAPS.flatMap((swap) => hidsAt(view, swap)))],
        [view],
    );
    const handleFormLoaded = useCallback((hid: string, form: IForm) => {
        setLoadedForms((loaded) => (loaded[hid] === form ? loaded : { ...loaded, [hid]: form }));
    }, []);
    const populatedView = useMemo<IView>(
        () => {
            const displays = new Map<string, IDisplay>(Object.entries(listedDisplays));
            SINGLE_DISPLAY_SWAPS.forEach((swap, index) => {
                const [displayHid] = hidsAt(view, swap);
                const display = singleDisplays[index];
                if (displayHid && display) displays.set(displayHid, display);
            });
            // The fields come from the view entity, from the loaded entities and from the entities
            // the view type already holds as objects.
            const fields = fieldsByHid([
                view.entity,
                ...Object.values(loadedEntities),
                ...ENTITY_SWAPS.flatMap((swap) => entityObjectsAt(view, swap)),
            ]);
            const withMenusAndDisplays = withPickedDisplays(allMenus ? populateActionMenus(view, allMenus) : view, displays);
            const withEntities = withSwapped(withMenusAndDisplays, ENTITY_SWAPS, new Map(Object.entries(loadedEntities)));
            const withForms = withSwapped(withEntities, FORM_SWAPS, new Map(Object.entries(loadedForms)));
            return withSwapped(withForms, FIELD_SWAPS, fields);
        },
        // One entry per single display swap, so the list keeps its length.
        [view, allMenus, listedDisplays, loadedEntities, loadedForms, ...singleDisplays],
    );
    // The entity keeps its bundle as a hid, but records are addressed by the bundle name.
    // The path stays empty until the bundle list is there.
    const { nameOf } = useBundleDirectory();
    const requestPath = useMemo(() => contentPathOf(view.entity, nameOf), [view.entity, nameOf]);

    if (!designerViewTypeKeyOf(view)) {
        return (
            <Box sx={{ p: 4 }}>
                <Text variant="body2" color="muted">
                    <T>Pick a view type to start designing.</T>
                </Text>
            </Box>
        );
    }
    if (!view.entity) {
        return (
            <Box sx={{ p: 4 }}>
                <Text variant="body2" color="muted">
                    <T>This view has no entity bound to it.</T>
                </Text>
            </Box>
        );
    }
    // Mount the provider only once the path is final, so the list loads once under the bundle name.
    if (!requestPath) return null;
    return (
        <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {listedDisplayHids.map((hid) => (
                <PreviewDisplayLoader key={hid} hid={hid} onLoaded={handleDisplayLoaded} />
            ))}
            {entityHids.map((hid) => (
                <PreviewEntityLoader key={hid} hid={hid} onLoaded={handleEntityLoaded} />
            ))}
            {formHids.map((hid) => (
                <PreviewFormLoader key={hid} hid={hid} onLoaded={handleFormLoaded} />
            ))}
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
                        contained to the designer's own context.
                        `readOnly` stops the drag, resize and create of the
                        calendar and the planner, so the preview never
                        changes real records (decision 23). */}
                    <View view={populatedView} readOnly />
                </ViewProvider>
            </ScopedSectionActions>
        </Box>
    );
}

/**
 * The loaded displays swapped in for the hids the designer holds.
 * `displays` has the loaded displays by their hid. A display that is still loading is not in it,
 * then its hid stays.
 */
function withPickedDisplays(view: IView, displays: Map<string, IDisplay>): IView {
    return withSwapped(view, DISPLAY_SWAPS, displays);
}

/**
 * The loaded documents swapped in for the hids at the places of the swaps.
 * `documents` has the loaded documents by their hid. A hid without a document stays.
 * It gives back the same view when nothing changed.
 */
function withSwapped(view: IView, swaps: IViewTypePreviewSwap[], documents: Map<string, unknown>): IView {
    if (documents.size === 0) return view;
    const pick = (value: unknown): unknown => (typeof value === 'string' ? documents.get(value) ?? value : value);
    const swapped: Partial<Record<ViewTypeKey, Record<string, unknown>>> = {};
    for (const swap of swaps) {
        const config = swapped[swap.viewType] ?? typeConfigOf(view, swap);
        if (!config) continue;
        const next = changeAt(config, stepsOf(swap), (value, list) => {
            if (!list) return pick(value);
            return Array.isArray(value) ? changeEntries(value, pick) : value;
        });
        if (next !== config) swapped[swap.viewType] = next;
    }
    if (Object.keys(swapped).length === 0) return view;
    return { ...view, viewType: { ...view.viewType, ...swapped } as IView['viewType'] };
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
    const swapped: Partial<Record<ViewTypeKey, Record<string, unknown>>> = {};
    for (const swap of MENU_SWAPS) {
        const config = swapped[swap.viewType] ?? typeConfigOf(view, swap);
        if (!config) continue;
        // A list drops the hids it can not resolve. A single menu keeps its hid when no menu is
        // loaded for it. So the list and detail pane reports the missing detail action and does
        // not fall back to the default display.
        const next = changeAt(config, stepsOf(swap), (raw, list) => {
            const resolved = list
                ? resolveList(raw)
                : (typeof raw === 'string' && raw ? byHid.get(raw) : undefined);
            return resolved === undefined ? raw : resolved;
        });
        if (next !== config) swapped[swap.viewType] = next;
    }

    // Bail out early when nothing actually changed — keeps reference
    // equality for ViewProvider's one-shot init.
    if (nextActions === undefined && Object.keys(swapped).length === 0) {
        return view;
    }

    const next: IView = { ...view };
    if (nextActions) next.actions = nextActions as IView['actions'];
    if (view.viewType) next.viewType = { ...view.viewType, ...swapped } as IView['viewType'];
    return next;
}
