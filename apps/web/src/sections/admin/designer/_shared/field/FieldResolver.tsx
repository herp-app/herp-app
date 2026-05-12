import type { IField, IFieldWidget } from 'herp-types';
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import useConfiguration from '../../../../../utils/useConfiguration';

/**
 * P4 — Embedded-shape → Reference-only persistence (in-memory side).
 *
 * Designers store sub-resources (sub-fields of FieldDocument/Block, items
 * of FieldMultiple, widget references) as hid-string references, not
 * embedded IField/IFieldWidget objects. The resolver holds the full
 * objects keyed by hid so every render site can ask `useResolvedField(hid)`
 * and get the live merged data — change-set wins, then savedSnapshot, then
 * the resolver map (filled by the DataLoader boundary), and lastly a lazy
 * `/fields/<hid>` fetch as a safety net.
 *
 * Hybrid strategy:
 *   1. The host (FormDesignerLoader, DisplayDesignerLoader) walks the
 *      loaded payload via `normalizeForResolver`, extracts every embedded
 *      sub-field/widget, registers them all in the resolver via the
 *      `register*` callbacks, and replaces each embedded value with its
 *      `_hid` string. This is the "eager bulk" half — covers everything
 *      reachable from the initial load.
 *   2. `useResolvedField` / `useResolvedWidget` (in `useResolved.ts`)
 *      consult the resolver map after change-set/savedSnapshot misses.
 *      A `useFieldFromResolverLazy` hook fetches `/fields/<hid>` on demand
 *      and registers the result. This handles the "lazy" half for hids
 *      that weren't reachable from the initial load (cross-form refs,
 *      runtime-added widgets, etc.).
 *
 * Provider state is plain React useState — the surface is small (one
 * write per registered entry, normally batched during the initial walk)
 * and lookups are cheap (object index). Live edits flow through
 * DesignerSave's change-set, not the resolver.
 */

export interface FieldResolverApi {
    fields: Record<string, IField>;
    widgets: Record<string, IFieldWidget>;
    /** Register or replace a field entry. Identical previous entries are
     *  detected via `_hid` equality and skipped to keep render cycles flat. */
    registerField(field: IField): void;
    /** Bulk registration — cheaper than N individual setStates during the
     *  initial DataLoader walk. */
    registerFields(list: IField[]): void;
    registerWidget(widget: IFieldWidget): void;
    registerWidgets(list: IFieldWidget[]): void;
}

const ResolverContext = createContext<FieldResolverApi | null>(null);

export function FieldResolverProvider({ children }: { children: ReactNode }) {
    const [fields, setFields] = useState<Record<string, IField>>({});
    const [widgets, setWidgets] = useState<Record<string, IFieldWidget>>({});

    const registerField = useCallback((field: IField) => {
        const hid = field._hid ? String(field._hid) : '';
        if (!hid) return;
        setFields((prev) => (prev[hid] === field ? prev : { ...prev, [hid]: field }));
    }, []);
    const registerFields = useCallback((list: IField[]) => {
        if (list.length === 0) return;
        setFields((prev) => {
            let next = prev;
            for (const f of list) {
                const hid = f?._hid ? String(f._hid) : '';
                if (!hid) continue;
                if (next[hid] === f) continue;
                if (next === prev) next = { ...prev };
                next[hid] = f;
            }
            return next;
        });
    }, []);
    const registerWidget = useCallback((widget: IFieldWidget) => {
        const hid = widget._hid ? String(widget._hid) : '';
        if (!hid) return;
        setWidgets((prev) => (prev[hid] === widget ? prev : { ...prev, [hid]: widget }));
    }, []);
    const registerWidgets = useCallback((list: IFieldWidget[]) => {
        if (list.length === 0) return;
        setWidgets((prev) => {
            let next = prev;
            for (const w of list) {
                const hid = w?._hid ? String(w._hid) : '';
                if (!hid) continue;
                if (next[hid] === w) continue;
                if (next === prev) next = { ...prev };
                next[hid] = w;
            }
            return next;
        });
    }, []);

    const api = useMemo<FieldResolverApi>(
        () => ({ fields, widgets, registerField, registerFields, registerWidget, registerWidgets }),
        [fields, widgets, registerField, registerFields, registerWidget, registerWidgets],
    );

    return <ResolverContext.Provider value={api}>{children}</ResolverContext.Provider>;
}

/** Returns the resolver API. `null` outside a `<FieldResolverProvider>` —
 *  callers MUST treat that as "no eager map, fall through to other lookups". */
export function useFieldResolver(): FieldResolverApi | null {
    return useContext(ResolverContext);
}

/** Look up a field by hid from the eager map only. No change-set / fetch
 *  fallback — that lives in `useResolvedField`. */
export function useFieldFromResolver(hid: string | undefined): IField | undefined {
    const resolver = useContext(ResolverContext);
    if (!hid || !resolver) return undefined;
    return resolver.fields[hid];
}

/** Same for widgets. */
export function useWidgetFromResolver(hid: string | undefined): IFieldWidget | undefined {
    const resolver = useContext(ResolverContext);
    if (!hid || !resolver) return undefined;
    return resolver.widgets[hid];
}

/**
 * Lazy fetch fallback. Triggers a `/fields/<hid>` query when the hid isn't
 * in the resolver yet and isn't a tempHid. Registers the result so future
 * lookups hit the map. Returns undefined while the fetch is in flight.
 */
export function useFieldFromResolverLazy(hid: string | undefined): IField | undefined {
    const resolver = useContext(ResolverContext);
    const fromMap = hid && resolver ? resolver.fields[hid] : undefined;
    const shouldFetch = !!hid
        && !!resolver
        && !fromMap
        && !hid.startsWith('__tmp_')
        && !hid.startsWith('__sim_');
    const { data } = useConfiguration<IField>(shouldFetch ? `/fields/${hid}` : undefined);
    const registerRef = useRef(resolver?.registerField);
    registerRef.current = resolver?.registerField;
    useEffect(() => {
        if (data && registerRef.current) registerRef.current(data);
    }, [data]);
    return fromMap ?? data ?? undefined;
}
