import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAtom } from "jotai";
import {
    Dialog, InputBase, List, ListSubheader, ListItemButton, ListItemText, Box, Typography, Chip,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import DisplayLoader from "../displays/DisplayLoader";
import T, { t } from "../translation/Translation";
import { paletteOpenAtom } from "../../app/AppContext";
import useRecordsSource from "./useRecordsSource";
import useNavigateSource from "./useNavigateSource";
import type { PaletteItem } from "./types";

const DEBOUNCE_MS = 200;

/**
 * Global command palette (⌘K / Ctrl+K). A cmdk-style overlay built on MUI:
 * grouped results, arrow/enter keyboard navigation and key hints. Queries the
 * navigation and records sources, debounced.
 */
export default function CommandPalette() {
    const [open, setOpen] = useAtom(paletteOpenAtom);
    const [query, setQuery] = useState("");
    const [items, setItems] = useState<PaletteItem[]>([]);
    const [activeTypes, setActiveTypes] = useState<string[]>([]);
    const [selected, setSelected] = useState(0);
    const [loading, setLoading] = useState(false);

    const records = useRecordsSource();
    const navigate = useNavigateSource();
    const reqId = useRef(0);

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

    // Reset when opening.
    useEffect(() => {
        if (open) {
            setQuery("");
            setItems([]);
            setActiveTypes([]);
            setSelected(0);
        }
    }, [open]);

    // Reset selection when the type filter changes.
    useEffect(() => { setSelected(0); }, [activeTypes]);

    // Debounced search across sources; ignore stale responses.
    useEffect(() => {
        if (!open) {
            return;
        }
        const id = ++reqId.current;
        if (!query.trim()) {
            setItems([]);
            setLoading(false);
            return;
        }
        setLoading(true);
        const timer = setTimeout(async () => {
            // allSettled so one failing source (e.g. records) does not blank the other.
            const settled = await Promise.allSettled([navigate.search(query), records.search(query)]);
            if (reqId.current !== id) {
                return;
            }
            for (const s of settled) {
                if (s.status === "rejected") {
                    // eslint-disable-next-line no-console
                    console.error("CommandPalette source failed", s.reason);
                }
            }
            setItems(settled.flatMap((s) => (s.status === "fulfilled" ? s.value : [])));
            setActiveTypes([]);
            setSelected(0);
            setLoading(false);
        }, DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [query, open, navigate, records]);

    // Distinct record types in the current results — drive the filter badges.
    const recordTypes = useMemo(() => {
        const seen = new Set<string>();
        for (const item of items) {
            if (item.group === "Records" && item.type) {
                seen.add(item.type);
            }
        }
        return [...seen];
    }, [items]);

    // Apply the active type filter to records (navigation is unaffected).
    const visible = useMemo(() => items.filter((item) =>
        item.group !== "Records" || activeTypes.length === 0 || (item.type ? activeTypes.includes(item.type) : false),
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

    const typeLabel = (type: string) => type.charAt(0).toUpperCase() + type.slice(1);

    return (
        <Dialog
            open={open}
            onClose={() => setOpen(false)}
            fullWidth
            maxWidth="sm"
            PaperProps={{ sx: { position: "fixed", top: 80, m: 0, borderRadius: 2 } }}
        >
            <Box sx={{ display: "flex", alignItems: "center", px: 2, py: 1.5, borderBottom: 1, borderColor: "divider" }}>
                <SearchIcon sx={{ color: "text.secondary", mr: 1 }} />
                <InputBase
                    autoFocus
                    fullWidth
                    placeholder={t("Search records and navigation…")}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={onKeyDown}
                />
            </Box>

            {recordTypes.length > 0 && (
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, px: 2, py: 1, borderBottom: 1, borderColor: "divider" }}>
                    {recordTypes.map((type) => {
                        const active = activeTypes.includes(type);
                        return (
                            <Chip
                                key={type}
                                size="small"
                                label={typeLabel(type)}
                                color={active ? "primary" : "default"}
                                variant={active ? "filled" : "outlined"}
                                onClick={() => toggleType(type)}
                            />
                        );
                    })}
                </Box>
            )}

            <Box sx={{ maxHeight: 360, overflowY: "auto" }}>
                {visible.length === 0 ? (
                    <Box sx={{ p: 3, textAlign: "center", color: "text.secondary" }}>
                        <Typography variant="body2">
                            {query.trim() ? (loading ? <T>Searching…</T> : <T>No results</T>) : <T>Type to search…</T>}
                        </Typography>
                    </Box>
                ) : (
                    <List dense disablePadding>
                        {groups.flatMap(([group, groupItems]) => [
                            <ListSubheader key={`h-${group}`} disableSticky><T>{group}</T></ListSubheader>,
                            ...groupItems.map((item) => {
                                const index = visible.indexOf(item);
                                return (
                                    <ListItemButton
                                        key={item.id}
                                        selected={index === selected}
                                        onMouseEnter={() => setSelected(index)}
                                        onClick={() => run(item)}
                                    >
                                        {item.displayId && item.values ? (
                                            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                                                <DisplayLoader displayId={item.displayId} values={item.values} />
                                            </Box>
                                        ) : (
                                            <ListItemText primary={item.label} secondary={item.sublabel} />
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

function Hint({ k, label }: { k: string; label: string }) {
    return (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, color: "text.secondary" }}>
            <Box component="kbd" sx={{ px: 0.5, py: 0.1, border: 1, borderColor: "divider", borderRadius: 0.5, fontSize: 11, lineHeight: 1.6 }}>{k}</Box>
            <Typography variant="caption"><T>{label}</T></Typography>
        </Box>
    );
}
