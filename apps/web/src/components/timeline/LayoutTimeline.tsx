import type { IBundle, IEntity, IMenu, ITimeline, ITimelineEntry, IValues } from "herp-types";
import type { ReactNode } from "react";
import { useAtomValue } from "jotai";
import { Box, Button, Icon as MuiIcon, Skeleton, Stack, Typography } from "@mui/material";
import T from "../translation/Translation";
import { menusAtom } from "../menus/MenuContext";
import MenuAction from "../menus/MenuAction";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isValidHid } from "../../utils/helper";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import { useTimeline, useHostRecordHid } from "./useTimeline";
import type { FieldOf } from "./timelineShared";
import TimelineEntry from "./TimelineRows";
import CommentInput from "./CommentInput";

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

    const { data: fetchedConfig } = useConfiguration<ITimeline>(
        !configOverride && isValidHid(configurationId) ? `/timelines/${configurationId}` : undefined,
    );
    const config = configOverride ?? fetchedConfig;
    // Skip the network feed when a preview feed is supplied.
    const { data: fetchedFeed, isLoading, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useTimeline(configurationId, !feedOverride);
    // Flatten the loaded pages (each newest-first, older pages appended).
    const fetchedEntries = fetchedFeed ? fetchedFeed.pages.flatMap((p) => p.data) : [];
    const feedEntries = feedOverride ?? fetchedEntries;

    // Target entity → field definitions for the change lines (labels + display widgets).
    const targetHid = getHid(config?.target);
    const { data: entity } = useConfiguration<IEntity>(isValidHid(targetHid) ? `/entities/${targetHid}` : undefined);
    const fieldOf: FieldOf = (path) => entity?.fields?.[path as keyof typeof entity.fields];

    // Refresh when the open document changes (a version is written) or a comment
    // fires the timeline:refresh signal — even while staying in the form.
    useSystemEvents(["content"], ["create", "update", "delete"], (event) => {
        if (event.payload?.content === parentHid) refetch();
    });
    useSystemEvents(["timeline"], ["refresh"], (event) => {
        if (event.payload?.content === parentHid) refetch();
    });

    const commentsEnabled = config ? config.sources?.comments === true : true;

    if (!isValidHid(parentHid)) return <TimelineEmpty />;

    // Backend returns newest-first; display oldest-top / newest-bottom.
    const entries = [...feedEntries].reverse();

    return (
        <Box sx={{ width: "100%" }}>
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

            {entries.length > 0 && (
                <TimelineRail>
                    {/* Older entries sit at the top (oldest-first display), so the
                        "load older" cut belongs above them. */}
                    {!feedOverride && hasNextPage && (
                        <LoadOlder loading={isFetchingNextPage} onClick={() => fetchNextPage()} />
                    )}
                    {entries.map((entry) => (
                        <TimelineEntry key={`${entry.source}:${entry.hid}`} entry={entry} config={config} fieldOf={fieldOf} />
                    ))}
                </TimelineRail>
            )}

            <TimelineActions actions={config?.actions} item={{ _hid: parentHid } as IValues} />

            {commentsEnabled && (
                <Box sx={{ mt: 1.5, pl: 5 }}>
                    <CommentInput parentHid={parentHid} onPosted={() => refetch()} />
                </Box>
            )}
        </Box>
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

/** Vertical rail behind the entries; each row places its marker on the line. */
function TimelineRail({ children }: { children: ReactNode }) {
    return (
        <Box sx={{ position: "relative" }}>
            <Box sx={{ position: "absolute", left: 15, top: 6, bottom: 6, width: "2px", bgcolor: "divider", zIndex: 0 }} />
            <Stack spacing={1.5} sx={{ position: "relative", zIndex: 1 }}>{children}</Stack>
        </Box>
    );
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
 *  events (`["content", <bundle>, <entity>]`). Renders nothing. */
function PluginChangeListener({ entityHid, onChange }: { entityHid: string; onChange: () => void }) {
    const { data: entity } = useConfiguration<IEntity>(isValidHid(entityHid) ? `/entities/${entityHid}` : undefined);
    const bundleHid = entity ? getHid(entity.bundle) : "";
    const { data: bundle } = useConfiguration<IBundle>(isValidHid(bundleHid) ? `/bundles/${bundleHid}` : undefined);
    const bundleName = bundle?.name ?? "";
    const entityName = entity?.name ?? "";
    useSystemEvents(["content", bundleName, entityName], ["create", "update", "delete"], () => {
        if (bundleName && entityName) onChange();
    });
    return null;
}
