import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Text } from "herp-ui";
import { useAtom, useAtomValue } from "jotai";
import { useQueryClient } from "@tanstack/react-query";
import {
    Dialog,
    InputBase,
    List,
    ListSubheader,
    ListItemButton,
    ListItemText,
    ListItemIcon,
    Box,
    Chip,
    IconButton,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import Icon from "../../ui/Icon";
import DisplayLoader from "../displays/DisplayLoader";
import T, { t } from "../translation/Translation";
import { paletteOpenAtom } from "../../app/AppContext";
import { menusAtom } from "../menus/MenuContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { getPaletteSources } from "./registry";
import "./sources"; // registers the built-in sources
import { flattenBySource, mergeSourceItems, normalizeSourceAnswer, type ItemsBySource } from "./mergeSourceItems";
import { deriveTypeChips } from "./typeChips";
import useTypeLabel from "./useTypeLabel";
import type { PaletteCtx, PaletteItem, PaletteSource, PaletteSourceAnswer } from "./types";

const DEBOUNCE_MS = 200;
/** Keep the last search around this long when reopening the palette. */
const RECENT_MS = 5 * 60 * 1000;

/**
 * Global command palette (⌘K / Ctrl+K). A cmdk-style overlay built on MUI:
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
    const [open, setOpen] = useAtom(paletteOpenAtom);
    const [query, setQuery] = useState("");
    const [bySource, setBySource] = useState<ItemsBySource>({});
    const items = useMemo(() => flattenBySource(bySource, getPaletteSources()), [bySource]);
    /** Type filter (`bundle__entity` keys), any combination; empty shows the per-type mix. */
    const [activeTypes, setActiveTypes] = useState<string[]>([]);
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
    /** The query the deferred sources last ran for — a type switch on it needs no debounce. */
    const lastDeferredQuery = useRef("");
    const inputRef = useRef<HTMLInputElement>(null);
    const selectedRef = useRef<HTMLDivElement | null>(null);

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

    // Remember the last search for 5 minutes: on open, only reset when the last
    // query is older than that; otherwise keep it (the search re-runs for fresh results).
    useEffect(() => {
        if (open && Date.now() - lastQueryTs.current > RECENT_MS) {
            setQuery("");
            setBySource({});
            setActiveTypes([]);
            setTypeCounts({});
            setSelected(0);
        }
    }, [open]);

    useEffect(() => { lastQueryTs.current = Date.now(); }, [query]);

    // A new query starts unfiltered: the type chips belong to the previous results.
    const changeQuery = (value: string) => {
        setQuery(value);
        setActiveTypes([]);
        setTypeCounts({});
    };

    // Reset selection when the type filter changes.
    useEffect(() => { setSelected(0); }, [activeTypes]);

    // Keep the keyboard-selected row scrolled into view.
    useEffect(() => { selectedRef.current?.scrollIntoView({ block: "nearest" }); }, [selected, items, activeTypes]);

    // Search across sources. Every answer is merged in per source id (replacing
    // that source's previous items) and only accepted while `id` is still the
    // latest request, so a late response of an old query never overwrites a
    // newer one. Instant sources (no network I/O) run right away on every
    // keystroke; the async sources wait for the debounce — except when only the
    // type filter changed, which re-runs them for the same query at once.
    useEffect(() => {
        if (!open) {
            return;
        }
        const id = ++reqId.current;
        if (!query.trim()) {
            setBySource({});
            setLoading(false);
            return;
        }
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
        const sources = getPaletteSources();

        for (const source of sources.filter((s) => s.instant)) {
            try {
                const result = source.search(query, ctx);
                if (result instanceof Promise) {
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
    }, [query, open, activeTypes]);

    // Type chips: every type with hits, from the per-type totals of the search
    // (not the hits on the page — one large type could fill that on its own).
    const typeChips = useMemo(() => deriveTypeChips(typeCounts), [typeCounts]);

    // Apply the active type filter to records (navigation is unaffected). The
    // filtered search answers with those types only; until it does, the mix is
    // narrowed client-side so the choice shows at once.
    const visible = useMemo(() => items.filter((item) =>
        item.group !== "Records" || activeTypes.length === 0 || (item.type !== undefined && activeTypes.includes(item.type)),
    ), [items, activeTypes]);

    const groups = useMemo(() => {
        const map = new Map<string, PaletteItem[]>();
        for (const item of visible) {
            const arr = map.get(item.group) ?? [];
            arr.push(item);
            map.set(item.group, arr);
        }
        return [...map.entries()];
    }, [visible]);

    // Chips combine: each click adds or removes one type from the filter.
    const toggleType = (type: string) => {
        setActiveTypes((prev) => (prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]));
    };

    const run = (item?: PaletteItem) => {
        if (!item) {
            return;
        }
        setOpen(false);
        void item.execute();
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelected((s) => Math.min(s + 1, visible.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelected((s) => Math.max(s - 1, 0));
        } else if (e.key === "Enter") {
            e.preventDefault();
            run(visible[selected]);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={() => setOpen(false)}
            fullWidth
            maxWidth="md"
            PaperProps={{ sx: { position: "fixed", top: 80, m: 0, borderRadius: 2 } }}
            TransitionProps={{ onEntered: () => inputRef.current?.select() }}
        >
            <Box sx={{ display: "flex", alignItems: "center", px: 2, py: 1.5, borderBottom: 1, borderColor: "divider" }}>
                <SearchIcon sx={{ color: "text.secondary", mr: 1 }} />
                <InputBase
                    autoFocus
                    inputRef={inputRef}
                    fullWidth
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
                        sx={{ color: "text.secondary", ml: 0.5 }}
                    >
                        <ClearIcon fontSize="small" />
                    </IconButton>
                )}
            </Box>

            {typeChips.length > 0 && (
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, px: 2, py: 1, borderBottom: 1, borderColor: "divider" }}>
                    {typeChips.map((chip) => (
                        <TypeChip
                            key={chip.type}
                            type={chip.type}
                            count={chip.count}
                            active={activeTypes.includes(chip.type)}
                            onClick={() => toggleType(chip.type)}
                        />
                    ))}
                </Box>
            )}

            <Box sx={{ maxHeight: 540, overflowY: "auto" }}>
                {visible.length === 0 ? (
                    <Box sx={{ p: 3, textAlign: "center", color: "text.secondary" }}>
                        <Text variant="body2">
                            {query.trim() ? (loading ? <T>Searching…</T> : <T>No results</T>) : <T>Type to search…</T>}
                        </Text>
                    </Box>
                ) : (
                    <List dense disablePadding>
                        {groups.flatMap(([group, groupItems]) => [
                            <ListSubheader
                                key={`h-${group}`}
                                disableSticky
                                sx={{
                                    bgcolor: (theme) => theme.palette.mode === "dark" ? "rgba(0,0,0,0.28)" : theme.palette.grey[200],
                                    lineHeight: "30px",
                                    // The kit label style (12px, 500), sentence case.
                                    fontSize: "var(--herp-text-label-size)",
                                    fontWeight: "var(--herp-text-label-weight)",
                                    letterSpacing: "var(--herp-text-label-letter-spacing)",
                                    color: "text.secondary",
                                }}
                            ><T>{group}</T></ListSubheader>,
                            ...groupItems.map((item) => {
                                const index = visible.indexOf(item);
                                const isRecord = item.group === "Records";
                                return (
                                    <ListItemButton
                                        key={item.id}
                                        ref={index === selected ? selectedRef : undefined}
                                        selected={index === selected}
                                        onMouseEnter={() => setSelected(index)}
                                        onClick={() => run(item)}
                                        sx={{ position: "relative", alignItems: "stretch", gap: 1, py: 0.75, pl: isRecord && item.type ? 3.5 : 2, borderBottom: 1, borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}
                                    >
                                        {isRecord && item.type && <TypeStrip type={item.type} />}
                                        {!isRecord && item.iconName && (
                                            <ListItemIcon sx={{ minWidth: 0, alignItems: "center", color: "text.secondary" }}>
                                                <Icon>{item.iconName}</Icon>
                                            </ListItemIcon>
                                        )}
                                        {item.displayId && item.values ? (
                                            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                                                <DisplayLoader displayId={item.displayId} values={item.values} />
                                            </Box>
                                        ) : (
                                            <ListItemText sx={{ my: "auto" }} primary={item.label} secondary={isRecord ? undefined : item.sublabel} />
                                        )}
                                    </ListItemButton>
                                );
                            }),
                        ])}
                    </List>
                )}
            </Box>

            <Box sx={{ display: "flex", gap: 2, px: 2, py: 1, borderTop: 1, borderColor: "divider" }}>
                <Hint k="↑↓" label="navigate" />
                <Hint k="↵" label="open" />
                <Hint k="esc" label="close" />
            </Box>
        </Dialog>
    );
}

/** One type filter chip: the type's label and its hit count, e.g. "Variants (85)". */
function TypeChip({ type, count, active, onClick }: { type: string; count: number; active: boolean; onClick: () => void }) {
    const label = useTypeLabel(type);
    return (
        <Chip
            size="small"
            label={`${label} (${count})`}
            color={active ? "primary" : "default"}
            variant={active ? "filled" : "outlined"}
            onClick={onClick}
        />
    );
}

/** Narrow vertical type label on the left of a record row. Absolutely
 *  positioned so a long type name never grows the row; clipped to the row
 *  height and — only when the rotated text is actually longer than the row —
 *  faded out at the top to signal the clipping. A short name that fits shows
 *  no fade. */
function TypeStrip({ type }: { type: string }) {
    const label = useTypeLabel(type);
    const containerRef = useRef<HTMLDivElement>(null);
    const textRef = useRef<HTMLDivElement>(null);
    const [faded, setFaded] = useState(false);

    // The label runs vertically (writing-mode), so it overflows along the row's
    // height axis. Re-measure on resize: the row height follows the async-loaded
    // display content, so a first-paint measurement alone would be stale.
    useLayoutEffect(() => {
        const container = containerRef.current;
        const text = textRef.current;
        if (!container || !text) {
            return;
        }
        const measure = () => setFaded(text.scrollHeight > container.clientHeight + 1);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(container);
        ro.observe(text);
        return () => ro.disconnect();
    }, [label]);

    return (
        <Box
            ref={containerRef}
            aria-hidden
            sx={{
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                width: 22,
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                overflow: "hidden",
                borderRight: 1,
                borderColor: "divider",
                bgcolor: "action.hover",
            }}
        >
            <Box
                ref={textRef}
                sx={{
                    writingMode: "vertical-rl",
                    transform: "rotate(180deg)",
                    textAlign: "center",
                    fontSize: 9,
                    lineHeight: 1.2,
                    letterSpacing: 0.5,
                    textTransform: "uppercase",
                    color: "text.secondary",
                    whiteSpace: "nowrap",
                    py: 0.5,
                    ...(faded ? {
                        maskImage: "linear-gradient(to top, transparent, #000 16px)",
                        WebkitMaskImage: "linear-gradient(to top, transparent, #000 16px)",
                    } : {}),
                }}
            >
                {label}
            </Box>
        </Box>
    );
}

function Hint({ k, label }: { k: string; label: string }) {
    return (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, color: "text.secondary" }}>
            <Box component="kbd" sx={{ px: 0.5, py: 0.1, border: 1, borderColor: "divider", borderRadius: 0.5, fontSize: 11, lineHeight: 1.6 }}>{k}</Box>
            <Text variant="caption"><T>{label}</T></Text>
        </Box>
    );
}
