import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chip, Dialog, Icon, IconButton, List, ListItem, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Text } from "herp-ui";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useQueryClient } from "@tanstack/react-query";
import DisplayLoader from "../displays/DisplayLoader";
import { useT } from "../translation/Translation";
import { paletteOpenAtom } from "../../app/AppContext";
import { menusAtom } from "../menus/MenuContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { getPaletteSources } from "./registry";
import "./sources"; // registers the built-in sources
import { flattenBySource, mergeSourceItems, normalizeSourceAnswer, type ItemsBySource } from "./mergeSourceItems";
import { deriveTypeChips } from "./typeChips";
import { notifyPaletteAtom, paletteNewsAtom, palettePanelAtom } from "./paletteState";
import useTypeLabel from "./useTypeLabel";
import styles from "./CommandPalette.module.css";
import { APPS_GROUP, type PaletteCtx, type PaletteItem, type PalettePanel, type PalettePanelHost, type PaletteSource, type PaletteSourceAnswer } from "./types";

/**
 * @file The search palette (Cmd/Ctrl+K) on herp-ui: navigation and record hits from the registered
 * sources, type chips to narrow the records, keyboard navigation. A record hit renders its entity's
 * search result display (two compact lines) with its type as a small word at the row's end (left
 * out while exactly one type chip is chosen); such a row is a `<div>` with button behaviour, so the
 * display may hold links or buttons. The rows use the kit's result row look. The window is a herp-ui
 * Dialog near the top of the page. The search bar, the chips, the result list and the key hints are
 * separate blocks. Each group is shown where its first item lists, and the arrow keys and Enter
 * follow the rows in the order they are shown.
 * An item with a panel (an app's palette entry) opens it in place of the search bar, the chips and
 * the results, under a bar with a back button and the panel's title; the palette stays open. The
 * panel stays mounted, hidden, while the palette is closed (the Dialog keeps its content mounted
 * while there is a panel), so its work goes on and Cmd+K shows it again within 5 minutes of the
 * last close; after that the palette opens on an empty search and the panel goes as with Back to
 * the search. The panel may close the palette itself the same way (`hide`). Back to the search, or
 * the panel closing itself, unmounts it. Opening the palette, or the panel going away, clears the
 * panel's "something new" mark. No source is asked while a panel is shown.
 * Opening the palette lets the sources read ahead (`prepare`), so their first answer comes at once.
 * An arrow key on an empty list keeps the first row chosen, so Enter runs it once rows come.
 * An empty search lists what the sources that answer one give (rows that lead back to a panel), and
 * a search that starts with `/` asks only the sources of slash commands; the hits of the sources not
 * asked go. A local source that answers later loses its rows of the older text at once. Back to the
 * search asks the sources again, and a panel that closes itself also empties the search. The chip
 * "Apps" narrows the list to the entries apps add, while there are some. It and the type chips
 * exclude each other: switching "Apps" on lets the chosen types go, choosing a type switches it off.
 */

const DEBOUNCE_MS = 200;
/** Keep the last search, and a panel left open, around this long when reopening the palette. */
const RECENT_MS = 5 * 60 * 1000;

/**
 * Global command palette (⌘K / Ctrl+K). A cmdk-style overlay built on herp-ui:
 * grouped results, arrow/enter keyboard navigation and key hints. Instant
 * (local) sources answer on every keystroke; the network-backed sources are
 * debounced and merged in per source as they resolve.
 *
 * Records come as a per-type mix (every matching type gets its share) together
 * with a hit count per type, shown as chips. Picking a chip re-runs the
 * network sources for that one type — the full ranked page of it — and the
 * chips keep the counts of the mix; clearing it returns to the mix.
 */
export default function CommandPalette() {
    const t = useT();
    const [open, setOpen] = useAtom(paletteOpenAtom);
    const [query, setQuery] = useState("");
    const [bySource, setBySource] = useState<ItemsBySource>({});
    const items = useMemo(() => flattenBySource(bySource, getPaletteSources()), [bySource]);
    /** Type filter (`bundle__entity` keys), any combination; empty shows the per-type mix. */
    const [activeTypes, setActiveTypes] = useState<string[]>([]);
    /** The chip "Apps": only the entries apps add are listed. */
    const [appsOnly, setAppsOnly] = useState(false);
    /** Hit count per type reported by the last unfiltered search — the chips. */
    const [typeCounts, setTypeCounts] = useState<Record<string, number>>({});
    const [selected, setSelected] = useState(0);
    const [loading, setLoading] = useState(false);

    // Shared context handed to every source (keeps sources hook-free / pluggable).
    const { go, goToContent } = useTabNavigate();
    const queryClient = useQueryClient();
    const menus = useAtomValue(menusAtom);
    const ctxRef = useRef<PaletteCtx>({ menus, go, goToContent, queryClient });
    ctxRef.current = { menus, go, goToContent, queryClient };

    const reqId = useRef(0);
    const lastQueryTs = useRef(0);
    /** When the palette was last closed: a panel left longer than `RECENT_MS` goes on the next open. */
    const lastClosedTs = useRef(0);
    /** The query the deferred sources last ran for — a type switch on it needs no debounce. */
    const lastDeferredQuery = useRef("");
    const inputRef = useRef<HTMLInputElement>(null);
    /** The query the palette opened with: selected once the opening is done, unless typed over. */
    const keptQueryRef = useRef("");
    const selectedRef = useRef<HTMLElement | null>(null);
    /** The panel in place of the search, kept while the palette is closed. */
    const [panel, setPanel] = useAtom(palettePanelAtom);
    const setNews = useSetAtom(paletteNewsAtom);
    const notify = useSetAtom(notifyPaletteAtom);
    /** The panel's area: it gets the focus when the palette opens on a panel. */
    const panelRef = useRef<HTMLDivElement>(null);

    // Global ⌘K / Ctrl+K toggle.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setOpen((o) => !o);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [setOpen]);

    /** Counts the returns from a panel to the search: each one asks the sources again, so no hit is stale. */
    const [searchRound, setSearchRound] = useState(0);
    // Back from a panel to the search: the caret goes back into the input. The mark of something
    // new belonged to the panel, so it goes with it, and the sources are asked again.
    const backToSearch = useCallback(() => {
        setPanel(null);
        setNews(false);
        setSearchRound((round) => round + 1);
    }, [setPanel, setNews]);

    // Remember the last search for 5 minutes: on open, only reset when the last
    // query is older than that; otherwise keep it (the search re-runs for fresh results).
    // A panel left for more than 5 minutes goes as with Back to search (its conversation stays with
    // the panel's own keeper), so the palette opens on a fresh empty search with its "Continue" row.
    // That time counts from the last close: the query only changes while the palette is open (a
    // panel's close() empties it, but takes the panel along), so the last close is the last use.
    useEffect(() => {
        if (!open) {
            lastClosedTs.current = Date.now();
            return;
        }
        const now = Date.now();
        const dropPanel = panel !== null && now - lastClosedTs.current > RECENT_MS;
        if (dropPanel) {
            backToSearch();
        }
        if (dropPanel || now - lastQueryTs.current > RECENT_MS) {
            keptQueryRef.current = "";
            setQuery("");
            setBySource({});
            setActiveTypes([]);
            setAppsOnly(false);
            setTypeCounts({});
            setSelected(0);
        } else {
            keptQueryRef.current = query;
        }
        // Runs on open and close only: the query and the panel are read here, not followed.
    }, [open]);

    useEffect(() => { lastQueryTs.current = Date.now(); }, [query]);

    // Opening the palette lets each source read ahead what its first answer needs (the entries
    // apps add), so the first keystrokes find it in the cache.
    useEffect(() => {
        if (!open) {
            return;
        }
        for (const source of getPaletteSources()) {
            try {
                source.prepare?.(ctxRef.current);
            } catch (e) {
                // eslint-disable-next-line no-console
                console.error(`CommandPalette source "${source.id}" failed to read ahead`, e);
            }
        }
    }, [open]);

    // Opening the palette shows whatever a panel had new: the mark on the trigger goes.
    useEffect(() => {
        if (open) {
            setNews(false);
        }
    }, [open, setNews]);

    // A panel that closes itself is done with what was typed: the search starts empty, so a
    // reflex Enter does not ask again.
    const closePanel = useCallback(() => {
        backToSearch();
        setQuery("");
        setActiveTypes([]);
        setAppsOnly(false);
        setTypeCounts({});
    }, [backToSearch]);
    // The panel gets the palette out of the way and stays mounted, as when the user closes it.
    const hidePanel = useCallback(() => setOpen(false), [setOpen]);
    useEffect(() => {
        if (open && !panel) {
            inputRef.current?.focus();
        }
        // Follows the panel only: opening the palette focuses the input through the Dialog.
    }, [panel]);

    // A new query starts unfiltered: the type chips belong to the previous results.
    const changeQuery = (value: string) => {
        setQuery(value);
        setActiveTypes([]);
        setAppsOnly(false);
        setTypeCounts({});
    };

    // Reset selection when the type filter changes.
    useEffect(() => { setSelected(0); }, [activeTypes, appsOnly]);

    // Keep the keyboard-selected row scrolled into view.
    useEffect(() => { selectedRef.current?.scrollIntoView({ block: "nearest" }); }, [selected, items, activeTypes]);

    // Search across sources. Every answer is merged in per source id (replacing
    // that source's previous items) and only accepted while `id` is still the
    // latest request, so a late response of an old query never overwrites a
    // newer one. Instant sources (no network I/O) run right away on every
    // keystroke; the async sources wait for the debounce — except when only the
    // type filter changed, which re-runs them for the same query at once.
    // No source runs while a panel is shown, also not when the palette opens on it again: its hits
    // would only sit behind the panel. A panel that opens also cancels a search still in its debounce.
    const panelShown = panel !== null;
    useEffect(() => {
        if (!open || panelShown) {
            return;
        }
        const id = ++reqId.current;
        // An empty search asks only the sources that answer one; a slash command only the sources of
        // commands, so no other hit comes between them; any other search asks every source.
        const empty = !query.trim();
        const slash = query.trimStart().startsWith("/");
        const sources = getPaletteSources().filter((source) => (empty ? source.emptyQuery === true : slash ? source.slashQuery === true : true));
        if (sources.length === 0) {
            setBySource({});
            setLoading(false);
            return;
        }
        // The hits of the sources not asked this time belong to an earlier search: they go.
        const asked = new Set(sources.map((source) => source.id));
        setBySource((prev) => (empty ? {} : Object.fromEntries(Object.entries(prev).filter(([sourceId]) => asked.has(sourceId)))));
        const ctx: PaletteCtx = { ...ctxRef.current, types: activeTypes.length > 0 ? activeTypes : undefined };
        const publish = (source: PaletteSource, answer: PaletteSourceAnswer) => {
            if (reqId.current !== id) {
                return;
            }
            const result = normalizeSourceAnswer(answer);
            setBySource((prev) => mergeSourceItems(prev, source.id, result.items));
            if (result.typeCounts) {
                setTypeCounts(result.typeCounts);
            }
        };
        const fail = (source: PaletteSource, reason: unknown) => {
            // eslint-disable-next-line no-console
            console.error(`CommandPalette source "${source.id}" failed`, reason);
            // Drop the source's stale items from the previous query; the others stay.
            publish(source, []);
        };

        for (const source of sources.filter((s) => s.instant)) {
            try {
                const result = source.search(query, ctx);
                if (result instanceof Promise) {
                    // Its rows of the older text go at once, so a quick Enter never runs one of them.
                    setBySource((prev) => mergeSourceItems(prev, source.id, []));
                    result.then((r) => publish(source, r), (e: unknown) => fail(source, e));
                } else {
                    publish(source, result);
                }
            } catch (e) {
                fail(source, e);
            }
        }
        setSelected(0);

        const deferred = sources.filter((s) => !s.instant);
        if (deferred.length === 0) {
            setLoading(false);
            return;
        }
        setLoading(true);
        const delay = lastDeferredQuery.current === query ? 0 : DEBOUNCE_MS;
        const timer = setTimeout(() => {
            lastDeferredQuery.current = query;
            // allSettled so one failing source (e.g. records) does not blank the others.
            void Promise.allSettled(deferred.map(async (source) => {
                try {
                    publish(source, await source.search(query, ctx));
                } catch (e) {
                    fail(source, e);
                }
            })).then(() => {
                if (reqId.current === id) {
                    setLoading(false);
                }
            });
        }, delay);
        return () => clearTimeout(timer);
    }, [query, open, panelShown, activeTypes, searchRound]);

    // Type chips: every type with hits, from the per-type totals of the search
    // (not the hits on the page — one large type could fill that on its own).
    const typeChips = useMemo(() => deriveTypeChips(typeCounts), [typeCounts]);

    // Apply the active type filter to records (navigation is unaffected). The
    // filtered search answers with those types only; until it does, the mix is
    // narrowed client-side so the choice shows at once.
    const appCount = useMemo(() => items.filter((item) => item.group === APPS_GROUP).length, [items]);
    // The chip "Apps" lists only the app entries, while there are some.
    const visible = useMemo(() => items.filter((item) => (appsOnly && appCount > 0
        ? item.group === APPS_GROUP
        : item.group !== "Records" || activeTypes.length === 0 || (item.type !== undefined && activeTypes.includes(item.type)))), [items, activeTypes, appsOnly, appCount]);

    // Each group is shown where its first item lists.
    const groups = useMemo(() => {
        const map = new Map<string, PaletteItem[]>();
        for (const item of visible) {
            const arr = map.get(item.group) ?? [];
            arr.push(item);
            map.set(item.group, arr);
        }
        return [...map.entries()];
    }, [visible]);
    /** The rows in the order they are shown: the arrow keys and Enter follow it. */
    const rows = useMemo(() => groups.flatMap(([, groupItems]) => groupItems), [groups]);

    // Type chips combine: each click adds or removes one type from the filter. A type chip and the
    // chip "Apps" exclude each other, so choosing a type switches "Apps" off. The caret goes back
    // into the input, so the keys keep working there.
    const toggleType = (type: string) => {
        setActiveTypes((prev) => (prev.includes(type) ? prev.filter((key) => key !== type) : [...prev, type]));
        setAppsOnly(false);
        inputRef.current?.focus();
    };
    // Switching "Apps" on lets the chosen types go, so they neither look chosen nor narrow the records.
    const toggleApps = () => {
        if (!appsOnly) {
            setActiveTypes((prev) => (prev.length === 0 ? prev : []));
        }
        setAppsOnly(!appsOnly);
        inputRef.current?.focus();
    };

    // A kept search is selected, so typing replaces it; text typed while the palette opened stays as it is.
    const selectKeptQuery = (isOpen: boolean) => {
        const inputElement = inputRef.current;
        if (isOpen && inputElement && keptQueryRef.current !== "" && inputElement.value === keptQueryRef.current) {
            inputElement.select();
        }
    };

    const run = (item?: PaletteItem) => {
        if (!item) {
            return;
        }
        // A panel opens in place of the results; the palette stays open.
        if (item.panel) {
            // Stamped with the choice: a panel chosen again (same id, same mount) sees a new request.
            setPanel({ ...item.panel, openedAt: Date.now() });
            return;
        }
        setOpen(false);
        void item.execute?.();
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            // Never below the first row: on an empty list the rows that come later start chosen.
            setSelected((s) => Math.max(0, Math.min(s + 1, rows.length - 1)));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelected((s) => Math.max(s - 1, 0));
        } else if (e.key === "Enter") {
            e.preventDefault();
            run(rows[selected]);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={() => setOpen(false)}
            fullWidth
            maxWidth="md"
            className={styles.dialog}
            initialFocus={panel ? panelRef : inputRef}
            onOpenChangeComplete={selectKeptQuery}
            keepMounted={panel !== null}
        >
            {panel ? (
                <PanelView
                    panel={panel}
                    panelRef={panelRef}
                    host={{ visible: open, openedAt: panel.openedAt ?? 0, notify, close: closePanel, hide: hidePanel }}
                    onBack={backToSearch}
                    backLabel={t("Back to search")}
                />
            ) : (
                <>
                    {/* The search bar. */}
                    <div className={styles.searchBar}>
                        <Icon name="search" className={styles.searchIcon} />
                        {/* A bare input as in a search bar (MUI's InputBase was one too): the kit's
                            TextField always draws a field box with a border. */}
                        <input
                            ref={inputRef}
                            type="text"
                            className={styles.searchInput}
                            placeholder={t("Search records and navigation…")}
                            value={query}
                            onChange={(e) => changeQuery(e.target.value)}
                            onKeyDown={onKeyDown}
                        />
                        {query && (
                            <IconButton
                                size="small"
                                aria-label={t("Clear search")}
                                onClick={() => { changeQuery(""); inputRef.current?.focus(); }}
                            >
                                <Icon name="clear" size="md" />
                            </IconButton>
                        )}
                    </div>

                    {(typeChips.length > 0 || appCount > 0) && (
                        <div className={styles.chips}>
                            {appCount > 0 && (
                                <Chip
                                    size="small"
                                    variant="outlined"
                                    label={`${t("Apps")} (${appCount})`}
                                    selected={appsOnly}
                                    onClick={toggleApps}
                                />
                            )}
                            {typeChips.map((chip) => (
                                <TypeChip
                                    key={chip.type}
                                    type={chip.type}
                                    count={chip.count}
                                    active={activeTypes.includes(chip.type)}
                                    onClick={() => toggleType(chip.type)}
                                />
                            ))}
                        </div>
                    )}

                    {/* The result list. */}
                    <div className={styles.results}>
                        {rows.length === 0 ? (
                            <Text variant="body2" color="muted" align="center" className={styles.empty}>
                                {query.trim() ? (loading ? t("Searching…") : t("No results")) : t("Type to search…")}
                            </Text>
                        ) : (
                            <List dense disablePadding>
                                {groups.flatMap(([group, groupItems]) => [
                                    <ListSubheader key={`h-${group}`} className={styles.groupHeader}>{t(group)}</ListSubheader>,
                                    ...groupItems.map((item) => {
                                        const index = rows.indexOf(item);
                                        const isRecord = item.group === "Records";
                                        const hasDisplay = Boolean(item.displayId && item.values);
                                        return (
                                            <ListItem key={item.id} divider>
                                                {/* A display may hold links or buttons: its row is a div, not a button. */}
                                                <ListItemButton
                                                    ref={index === selected ? selectedRef : undefined}
                                                    variant="result"
                                                    element={hasDisplay ? "div" : "button"}
                                                    selected={index === selected}
                                                    onMouseEnter={() => setSelected(index)}
                                                    onClick={() => run(item)}
                                                >
                                                    {!isRecord && item.iconName && (
                                                        <ListItemIcon><Icon name={item.iconName} /></ListItemIcon>
                                                    )}
                                                    {item.displayId && item.values ? (
                                                        <div className={styles.display}>
                                                            <DisplayLoader displayId={item.displayId} values={item.values} />
                                                        </div>
                                                    ) : (
                                                        <ListItemText primary={item.label} secondary={isRecord ? undefined : item.sublabel} />
                                                    )}
                                                    {/* With one type chip chosen every row has that type: the word would only repeat. */}
                                                    {isRecord && item.type && activeTypes.length !== 1 && <TypeLabel type={item.type} />}
                                                </ListItemButton>
                                            </ListItem>
                                        );
                                    }),
                                ])}
                            </List>
                        )}
                    </div>
                </>
            )}

            <div className={styles.hints}>
                {!panel && <Hint k="↑↓" label={t("navigate")} />}
                {!panel && <Hint k="↵" label={t("open")} />}
                <Hint k="esc" label={t("close")} />
            </div>
        </Dialog>
    );
}

/**
 * A panel in place of the search: a bar with the way back to the search and the panel's title, and
 * the panel below it. Keyed by the panel's id, so another panel never takes over this one's state.
 */
function PanelView({ panel, panelRef, host, onBack, backLabel }: {
    panel: PalettePanel;
    panelRef: React.RefObject<HTMLDivElement>;
    host: PalettePanelHost;
    /** Back to the search with what was typed. */
    onBack: () => void;
    /** Already translated. */
    backLabel: string;
}) {
    return (
        <>
            <div className={styles.searchBar}>
                <IconButton size="small" aria-label={backLabel} title={backLabel} onClick={onBack}>
                    <Icon name="arrow_back" size="md" />
                </IconButton>
                {panel.iconName && <Icon name={panel.iconName} className={styles.searchIcon} />}
                <Text variant="subtitle2" component="span" className={styles.panelTitle}>{panel.title}</Text>
            </div>
            <div key={panel.id} ref={panelRef} tabIndex={-1} className={styles.panel}>
                {panel.render(host)}
            </div>
        </>
    );
}

/** One type filter chip: the type's label and its hit count, e.g. "Variants (85)". */
function TypeChip({ type, count, active, onClick }: { type: string; count: number; active: boolean; onClick: () => void }) {
    const label = useTypeLabel(type);
    return <Chip size="small" variant="outlined" label={`${label} (${count})`} selected={active} onClick={onClick} />;
}

/** The record's type as a small muted word at the row's end (designer, 2026-11-19: no rotated strip). */
function TypeLabel({ type }: { type: string }) {
    const label = useTypeLabel(type);
    return <Text variant="caption" color="muted" component="span" className={styles.typeLabel}>{label}</Text>;
}

/** A key and what it does, e.g. "esc close"; `label` is already translated. */
function Hint({ k, label }: { k: string; label: string }) {
    return (
        <span className={styles.hint}>
            <kbd className={styles.kbd}>{k}</kbd>
            <Text variant="caption" component="span">{label}</Text>
        </span>
    );
}
