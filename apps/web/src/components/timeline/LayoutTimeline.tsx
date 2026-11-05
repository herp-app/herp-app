import type { IBundle, IEntity, IMenu, ISchema, ITimeline, ITimelineEntry, IValues } from "herp-types";
import type { ReactNode } from "react";
import { useState } from "react";
import { useAtomValue } from "jotai";
import { Box, Button, Icon as MuiIcon, Skeleton, Stack, Typography } from "@mui/material";
import T from "../translation/Translation";
import { menusAtom } from "../menus/MenuContext";
import MenuAction from "../menus/MenuAction";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isHidOrTempId } from "../../utils/helper";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import { useT } from "../translation/Translation";
import { useTimeline, useHostRecordHid } from "./useTimeline";
import { resolveChangeField, type ResolveChangeField } from "./fieldChanges";
import TimelineEntry from "./TimelineRows";
import CommentInput from "./CommentInput";
import TimelineSettings from "./TimelineSettings";
import { timelineOrderAtom } from "../../app/AppContext";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";

/**
 * @file The timeline layout element: the aggregated, collapsible activity feed of the host record
 * with its composer and actions, and the listeners that keep it live.
 */

/**
 * LayoutTimeline — aggregated activity feed for the open content document,
 * rendered GitHub-style: a vertical rail on the left; comments as cards,
 * changes inline (no card). Config + parent come from the host record (form or
 * display), like LayoutEmbedded. Plug-in entries render through their source's
 * configured Display (author-controlled appearance).
 */
export default function LayoutTimeline({ configurationId, configOverride, feedOverride }: {
    configurationId: string;
    /** Designer preview: render this in-progress config instead of fetching the saved one. */
    configOverride?: ITimeline;
    /** Designer preview: render this feed (from the preview endpoint) instead of fetching. */
    feedOverride?: ITimelineEntry[];
}) {
    const parentHid = useHostRecordHid();
    // Reading order — one setting for every timeline (see TimelineSettings).
    const newestFirst = useAtomValue(timelineOrderAtom) === "newest-first";

    // Without a host record (a create form) there is no feed: nothing to read the config and the
    // target entity for. Both are structure reads on the side, quiet on 403.
    const hasHost = isHidOrTempId(parentHid);
    const { data: fetchedConfig } = useConfiguration<ITimeline>(
        !configOverride && hasHost && isHidOrTempId(configurationId) ? `/timelines/${configurationId}` : undefined,
        QUIET_FORBIDDEN,
    );
    const config = configOverride ?? fetchedConfig;
    // Skip the network feed when a preview feed is supplied.
    const { data: fetchedFeed, isLoading, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useTimeline(configurationId, !feedOverride);
    // Flatten the loaded pages (each newest-first, older pages appended).
    const fetchedEntries = fetchedFeed ? fetchedFeed.pages.flatMap((p) => p.data) : [];
    const feedEntries = feedOverride ?? fetchedEntries;

    // Target entity → field definitions for the change lines (labels + display
    // widgets). Paths may reach into embedded documents and list entries, so
    // they are walked through the (deeply populated) entity schema.
    const t = useT();
    const targetHid = getHid(config?.target);
    const { data: entity } = useConfiguration<IEntity>(hasHost && isHidOrTempId(targetHid) ? `/entities/${targetHid}` : undefined, QUIET_FORBIDDEN);
    const resolveChange: ResolveChangeField = (path) => resolveChangeField(entity?.fields as ISchema | undefined, path, t);

    // Refresh when the open document changes (a version is written) or a comment
    // fires the timeline:refresh signal — even while staying in the form.
    useSystemEvents(["content"], ["create", "update", "delete"], (event) => {
        if (event.payload?.content === parentHid) refetch();
    });
    useSystemEvents(["timeline"], ["refresh"], (event) => {
        if (event.payload?.content === parentHid) refetch();
    });

    const commentsEnabled = config ? config.sources?.comments === true : true;

    if (!isHidOrTempId(parentHid)) return <TimelineEmpty />;

    // Backend returns newest-first. Collapsing always works on the chronological
    // order (oldest → newest), so its "keep the first/last of a run" semantics
    // stay fixed; the finished list is mirrored afterwards when the user reads
    // newest-first.
    const entries = [...feedEntries].reverse();

    // Collapse: a consecutive run of a `collapsible` source (matched by entry
    // source = plug-in entity hid) folds its middle into a "N more" group once it
    // reaches the threshold — keeping the first and last of the run visible.
    const plugins = config?.sources?.plugins ?? [];
    const collapsibleSources = new Set(plugins.filter((p) => p.collapsible).map((p) => getHid(p.entity)));
    const sourceLabel = (source: string): string => plugins.find((p) => getHid(p.entity) === source)?.label ?? "";
    // Per-source collapse settings fall back to the timeline default, then the
    // built-in 4 / 1 / 1.
    const num = (value: unknown, fallback: number): number => (typeof value === "number" && value >= 0 ? value : fallback);
    const defThreshold = num(config?.collapseThreshold, 4);
    const defBefore = num(config?.collapseVisibleBefore, 1);
    const defAfter = num(config?.collapseVisibleAfter, 1);
    const settingsFor = (source: string) => {
        const p = plugins.find((pl) => getHid(pl.entity) === source);
        return {
            threshold: num(p?.collapseThreshold, defThreshold),
            before: num(p?.collapseVisibleBefore, defBefore),
            after: num(p?.collapseVisibleAfter, defAfter),
        };
    };
    const items = orderedItems(collapseRuns(entries, collapsibleSources, settingsFor), newestFirst);

    // The composer block sits at the end the newest entries are on: below the
    // rail when reading oldest-first, above it when reading newest-first.
    const composer = (
        <>
            <TimelineActions actions={config?.actions} item={{ _hid: parentHid } as IValues} />
            {commentsEnabled && (
                <Box sx={{ mt: 1.5, pl: 5 }}>
                    <CommentInput parentHid={parentHid} onPosted={() => refetch()} />
                </Box>
            )}
        </>
    );

    return (
        <Box sx={{ width: "100%" }}>
            <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                <TimelineSettings />
            </Box>
            {/* Plug-in records are separate documents — their content events carry
                their own hid, not the parent's, so the parent-scoped listener above
                misses them. One listener per plug-in source refetches on changes to
                that entity. */}
            {(config?.sources?.plugins ?? []).map((p) => (
                <PluginChangeListener key={String(p.entity)} entityHid={getHid(p.entity)} onChange={refetch} />
            ))}

            {isLoading && !fetchedFeed && (
                <Stack spacing={1}>
                    {[0, 1, 2].map((i) => <Skeleton key={i} variant="rectangular" height={40} />)}
                </Stack>
            )}

            {!isLoading && entries.length === 0 && <TimelineEmpty />}

            {newestFirst && composer}

            {entries.length > 0 && (
                <TimelineRail>
                    {/* The "load older" cut belongs at the end the oldest entries
                        are on: above them when reading oldest-first, below them
                        when reading newest-first. */}
                    {!feedOverride && hasNextPage && !newestFirst && (
                        <LoadOlder loading={isFetchingNextPage} onClick={() => fetchNextPage()} />
                    )}
                    {items.map((item) => (
                        "collapsed" in item
                            ? <CollapsedGroup
                                key={`collapsed:${item.collapsed[0]?.source}:${item.collapsed[0]?.hid}`}
                                entries={item.collapsed}
                                label={sourceLabel(item.collapsed[0]?.source ?? "")}
                                config={config}
                                resolveChange={resolveChange}
                              />
                            : <TimelineEntry key={`${item.entry.source}:${item.entry.hid}`} entry={item.entry} config={config} resolveChange={resolveChange} />
                    ))}
                    {!feedOverride && hasNextPage && newestFirst && (
                        <LoadOlder loading={isFetchingNextPage} onClick={() => fetchNextPage()} />
                    )}
                </TimelineRail>
            )}

            {!newestFirst && composer}
        </Box>
    );
}

type RenderItem = { entry: ITimelineEntry } | { collapsed: ITimelineEntry[] };

/** The collapsed list in reading order: chronological as built, or mirrored for
 *  newest-first — a collapsed group's own entries flip with it, so an expanded
 *  group reads the same way as the rest. */
export function orderedItems(items: RenderItem[], newestFirst: boolean): RenderItem[] {
    if (!newestFirst) return items;
    return [...items].reverse().map((item) =>
        "collapsed" in item ? { collapsed: [...item.collapsed].reverse() } : item);
}

/** Fold consecutive runs of a collapsible source into a "N more" group, keeping
 *  `visibleBefore` entries at the start and `visibleAfter` at the end of the run
 *  visible. Only runs of a collapsible source that reach `threshold` and still
 *  have a hidden middle collapse; everything else passes through unchanged. */
function collapseRuns(
    entries: ITimelineEntry[],
    collapsible: Set<string>,
    settingsFor: (source: string) => { threshold: number; before: number; after: number },
): RenderItem[] {
    const out: RenderItem[] = [];
    let i = 0;
    while (i < entries.length) {
        const source = entries[i].source;
        let j = i;
        while (j < entries.length && entries[j].source === source) j++;
        const run = entries.slice(i, j);
        // `run` is oldest → newest (display order: oldest at top, newest at the
        // bottom near the comment input). Chronologically: `after` = older, kept
        // visible AFTER the cut (higher up, the run's start); `before` = newer,
        // kept visible BEFORE the cut (lower down near the comment field, the
        // run's end).
        const { threshold, before, after } = settingsFor(source);
        const middle = run.slice(after, run.length - before);
        if (collapsible.has(source) && run.length >= threshold && middle.length >= 1) {
            for (const entry of run.slice(0, after)) out.push({ entry });
            out.push({ collapsed: middle });
            for (const entry of run.slice(run.length - before)) out.push({ entry });
        } else {
            for (const entry of run) out.push({ entry });
        }
        i = j;
    }
    return out;
}

/** A collapsed run rendered as a "N more <label>" toggle; expands in place. */
function CollapsedGroup({ entries, label, config, resolveChange }: { entries: ITimelineEntry[]; label: string; config?: ITimeline; resolveChange: ResolveChangeField }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    // Plural/singular via the translation `{{d}}` selector on the count; the label
    // gets a simple English plural, overridable per language in the translation.
    const moreText = label
        ? t("$count more {{d($count = 1 >> $label; >> $plural)}}", { "$count": entries.length, "$label": label, "$plural": `${label}s` })
        : t("$count more", { "$count": entries.length });
    if (open) {
        return <>{entries.map((entry) => (
            <TimelineEntry key={`${entry.source}:${entry.hid}`} entry={entry} config={config} resolveChange={resolveChange} />
        ))}</>;
    }
    return (
        <Box sx={{ display: "flex", alignItems: "stretch", minHeight: 30 }}>
            {/* Vertical jagged rail segment (the horizontal tear rotated 90°) —
                reads as the stream squeezed together. This row draws no straight
                line, so the rail is genuinely interrupted here. Extends 6px past
                each end to meet the neighbouring rows' line segments. */}
            <Box sx={{ width: 32, flexShrink: 0, display: "flex", justifyContent: "center", alignItems: "stretch", zIndex: 1, my: "-6px" }}>
                <ZigZag vertical />
            </Box>
            {/* Horizontal jagged "tear" flanking the toggle — a broken stream. */}
            <Box sx={{ flex: 1, display: "flex", alignItems: "center", gap: 1, pr: 1 }}>
                <ZigZag />
                <Button size="small" variant="text" onClick={() => setOpen(true)} sx={{ textTransform: "none", color: "text.secondary", whiteSpace: "nowrap" }}>
                {moreText}
                </Button>
                <ZigZag />
            </Box>
        </Box>
    );
}

/** A jagged "tear" line (themed divider colour via an SVG mask). Horizontal by
 *  default — flanks a collapsed group's toggle to read as a broken stream;
 *  `vertical` rotates the same pattern 90° for the collapsed rail segment. */
function ZigZag({ vertical = false }: { vertical?: boolean }) {
    const hMask = "url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='18'%20height='12'%3E%3Cpath%20d='M0%209%20L4.5%203%20L9%209%20L13.5%203%20L18%209'%20fill='none'%20stroke='black'%20stroke-width='2'/%3E%3C/svg%3E\")";
    const vMask = "url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='12'%20height='18'%3E%3Cpath%20d='M9%200%20L3%204.5%20L9%209%20L3%2013.5%20L9%2018'%20fill='none'%20stroke='black'%20stroke-width='2'/%3E%3C/svg%3E\")";
    const mask = vertical ? vMask : hMask;
    return (
        <Box aria-hidden sx={{
            bgcolor: "divider",
            ...(vertical
                ? { width: "12px", alignSelf: "stretch", maskRepeat: "repeat-y", WebkitMaskRepeat: "repeat-y", maskSize: "12px 18px", WebkitMaskSize: "12px 18px" }
                : { height: "12px", flex: 1, maskRepeat: "repeat-x", WebkitMaskRepeat: "repeat-x", maskSize: "18px 12px", WebkitMaskSize: "18px 12px" }),
            maskImage: mask,
            WebkitMaskImage: mask,
        }} />
    );
}

/** Shown when there is no host record / nothing to display. */
function TimelineEmpty() {
    return (
        <Box sx={{ py: 2, px: 1, color: "text.secondary", textAlign: "center" }}>
            <Typography variant="body2"><T>No timeline available</T></Typography>
        </Box>
    );
}

/** "——— load older ———" cut above the oldest loaded entry; loads the next
 *  (older) page on click. Only shown when another page exists. */
function LoadOlder({ loading, onClick }: { loading: boolean; onClick: () => void }) {
    return (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, pl: 5, pr: 1 }}>
            <Box sx={{ flex: 1, height: "1px", bgcolor: "divider" }} />
            <Button size="small" variant="text" onClick={onClick} disabled={loading} sx={{ whiteSpace: "nowrap" }}>
                {loading ? <T>Loading…</T> : <T>Load older</T>}
            </Button>
            <Box sx={{ flex: 1, height: "1px", bgcolor: "divider" }} />
        </Box>
    );
}

/** Vertical rail behind the entries. The connector line is drawn per-row (see
 *  RailMarker) so a collapsed run can interrupt it with a zigzag — no continuous
 *  line to colour-mask against the (placement-dependent) background. */
function TimelineRail({ children }: { children: ReactNode }) {
    return <Stack spacing={1.5} sx={{ position: "relative" }}>{children}</Stack>;
}

/** Configured menu actions rendered above the comment input (e.g. "Create
 *  E-Mail"). Each resolves to a full menu (from the global menu store) and
 *  navigates via the standard MenuAction with the parent record as context —
 *  same pattern as a view's row actions. */
function TimelineActions({ actions, item }: { actions?: IMenu[]; item: IValues }) {
    const allMenus = useAtomValue(menusAtom);
    const menus = (actions ?? [])
        .map((a) => {
            // Already-populated menu object, or resolve a hid against the store.
            if (a && typeof a === "object" && (a as IMenu).action) return a as IMenu;
            const hid = getHid(a) || String((a as { _hid?: unknown })?._hid ?? a ?? "");
            return allMenus.find((m) => String(m._hid) === hid);
        })
        .filter(Boolean) as IMenu[];

    if (menus.length === 0) return null;

    return (
        <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mt: 1.5, pl: 5 }}>
            {menus.map((menu) => (
                <MenuAction key={String(menu._hid)} menu={menu} item={item}>
                    <Button
                        size="small"
                        variant="outlined"
                        startIcon={menu.icon ? <MuiIcon fontSize="small">{menu.icon}</MuiIcon> : undefined}
                    >
                        {menu.label}
                    </Button>
                </MenuAction>
            ))}
        </Stack>
    );
}

/** Refetches the feed when a record of a configured plug-in entity changes.
 *  Plug-in entries are separate documents, so their content events carry their
 *  own hid (not the parent's) and the parent-scoped listener misses them. This
 *  resolves the plug-in entity's bundle/name and subscribes to its content
 *  events (`["content", <bundle>, <entity>]`). Renders nothing. A source whose
 *  entity the user holds no content right on (a quiet 403) is not in the feed
 *  either: no subscription then. */
function PluginChangeListener({ entityHid, onChange }: { entityHid: string; onChange: () => void }) {
    const { data: entity } = useConfiguration<IEntity>(isHidOrTempId(entityHid) ? `/entities/${entityHid}` : undefined, QUIET_FORBIDDEN);
    const bundleHid = entity ? getHid(entity.bundle) : "";
    const { data: bundle } = useConfiguration<IBundle>(isHidOrTempId(bundleHid) ? `/bundles/${bundleHid}` : undefined, QUIET_FORBIDDEN);
    const bundleName = bundle?.name ?? "";
    const entityName = entity?.name ?? "";
    useSystemEvents(["content", bundleName, entityName], ["create", "update", "delete"], () => {
        if (bundleName && entityName) onChange();
    });
    return null;
}
