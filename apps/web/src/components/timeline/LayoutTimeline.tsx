import type { IEntity, IMenu, ISchema, ITimeline, ITimelineEntry, IValues } from "herp-types";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { ActivityGroup, Button, Icon, Skeleton, Text } from "herp-ui";
import T from "../translation/Translation";
import MenuAction from "../menus/MenuAction";
import useResolvedMenus from "../menus/useResolvedMenus";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isHidOrTempId } from "../../utils/helper";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import { useT } from "../translation/Translation";
import { timelineCountKey, useTimeline, useHostRecordHid } from "./useTimeline";
import { resolveChangeField, type ResolveChangeField } from "./fieldChanges";
import TimelineEntry from "./TimelineRows";
import CommentInput from "./CommentInput";
import TimelineSettings from "./TimelineSettings";
import { timelineOrderAtom } from "../../app/AppContext";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";
import useBundleDirectory from "../../utils/useBundleDirectory";
import styles from "./LayoutTimeline.module.css";

/**
 * @file The timeline layout element: the aggregated, collapsible activity feed of the host record
 * on herp-ui (ActivityGroup per month, ActivityItems, the board's look), with its composer and the
 * timeline's actions (acting on the host record), and the listeners that keep it live (each update
 * of the feed also refreshes the timeline's event count of the sidebar rail). The timeline settings
 * (gear) sit at the end of the first month's line (designer, 2026-11-19).
 */

/**
 * LayoutTimeline — aggregated activity feed for the open content document,
 * grouped by month; each entry an icon of its kind, its text, who and when. Config + parent come from the host record (form or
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
    const { data: fetchedFeed, isLoading, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, dataUpdatedAt } = useTimeline(configurationId, !feedOverride);
    // Every update of the feed (also one by a plug-in source's change) refreshes the timeline's
    // event count, which the sidebar rail shows on the section holding this timeline.
    const queryClient = useQueryClient();
    useEffect(() => {
        if (!dataUpdatedAt || feedOverride) return;
        queryClient.invalidateQueries({ queryKey: timelineCountKey(configurationId, parentHid) });
    }, [dataUpdatedAt, feedOverride, queryClient, configurationId, parentHid]);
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
                <div className={styles.composer}>
                    <CommentInput parentHid={parentHid} onPosted={() => refetch()} />
                </div>
            )}
        </>
    );

    return (
        <div className={styles.root}>
            {/* Without entries there is no month line to carry the settings: they keep a row of their own. */}
            {entries.length === 0 && <div className={styles.settings}>
                <TimelineSettings />
            </div>}
            {/* Plug-in records are separate documents — their content events carry
                their own hid, not the parent's, so the parent-scoped listener above
                misses them. One listener per plug-in source refetches on changes to
                that entity. */}
            {(config?.sources?.plugins ?? []).map((p) => (
                <PluginChangeListener key={String(p.entity)} entityHid={getHid(p.entity)} onChange={refetch} />
            ))}

            {isLoading && !fetchedFeed && (
                <div className={styles.loading}>
                    {[0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={40} />)}
                </div>
            )}

            {!isLoading && entries.length === 0 && <TimelineEmpty />}

            {newestFirst && composer}

            {entries.length > 0 && <>
                {/* The "load older" cut belongs at the end the oldest entries
                    are on: above them when reading oldest-first, below them
                    when reading newest-first. */}
                {!feedOverride && hasNextPage && !newestFirst && (
                    <LoadOlder loading={isFetchingNextPage} onClick={() => fetchNextPage()} />
                )}
                {monthGroups(items).map((group, index) => (
                    <ActivityGroup
                        key={group.key}
                        // The settings sit at the end of the first month's line, beside the entries they steer.
                        label={index === 0
                            ? <span className={styles.groupLabelWithSettings}>{group.label}<TimelineSettings /></span>
                            : group.label}
                    >
                        {group.items.map((item) => (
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
                    </ActivityGroup>
                ))}
                {!feedOverride && hasNextPage && newestFirst && (
                    <LoadOlder loading={isFetchingNextPage} onClick={() => fetchNextPage()} />
                )}
            </>}

            {!newestFirst && composer}
        </div>
    );
}

type RenderItem = { entry: ITimelineEntry } | { collapsed: ITimelineEntry[] };

/** The first entry of a render item (a collapsed group by its first entry). */
function firstEntry(item: RenderItem): ITimelineEntry | undefined {
    return "collapsed" in item ? item.collapsed[0] : item.entry;
}

/** Consecutive items of one month as a group, headed by the month in the browser's locale. */
export function monthGroups(items: RenderItem[]): Array<{ key: string; label: string; items: RenderItem[] }> {
    const groups: Array<{ key: string; label: string; items: RenderItem[] }> = [];
    // The month of the group that is open. The group's key also carries its position (a month may
    // come twice in an unsorted feed), so the month is compared on its own: compared with the key,
    // no entry ever joined a group and every entry got its own month heading.
    let openMonth: string | undefined;
    for (const item of items) {
        const ts = firstEntry(item)?.ts;
        const date = ts ? new Date(ts) : undefined;
        const valid = date && !Number.isNaN(date.getTime());
        const month = valid ? `${date.getFullYear()}-${date.getMonth()}` : "unknown";
        const last = groups[groups.length - 1];
        if (last && openMonth === month) {
            last.items.push(item);
            continue;
        }
        const label = valid ? date.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "";
        groups.push({ key: `${month}:${groups.length}`, label, items: [item] });
        openMonth = month;
    }
    return groups;
}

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
        <li className={styles.more}>
            <span className={styles.rule} aria-hidden="true" />
            <Button size="small" color="inherit" onClick={() => setOpen(true)}>{moreText}</Button>
            <span className={styles.rule} aria-hidden="true" />
        </li>
    );
}

/** Shown when there is no host record / nothing to display. */
function TimelineEmpty() {
    return (
        <Text color="muted" className={styles.empty}><T>No timeline available</T></Text>
    );
}

/** "——— load older ———" cut above the oldest loaded entry; loads the next
 *  (older) page on click. Only shown when another page exists. */
function LoadOlder({ loading, onClick }: { loading: boolean; onClick: () => void }) {
    return (
        <div className={styles.more}>
            <span className={styles.rule} aria-hidden="true" />
            <Button size="small" onClick={onClick} loading={loading}>
                <T>Load older</T>
            </Button>
            <span className={styles.rule} aria-hidden="true" />
        </div>
    );
}

/** Configured menu actions rendered above the comment input (e.g. "Create
 *  E-Mail"). Each resolves to a full menu (useResolvedMenus) and navigates via
 *  the standard MenuAction with the parent record as context — same pattern as
 *  a view's row actions. An entry's own actions (its display's) act on the
 *  entry instead, see TimelineEntryActions. */
function TimelineActions({ actions, item }: { actions?: IMenu[]; item: IValues }) {
    const menus = useResolvedMenus(actions);

    if (menus.length === 0) return null;

    return (
        <div className={styles.actions}>
            {menus.map((menu) => (
                <MenuAction key={String(menu._hid)} menu={menu} item={item}>
                    <Button
                        size="small"
                        variant="outlined"
                        startIcon={menu.icon ? <Icon name={menu.icon} size="md" /> : undefined}
                    >
                        {menu.label}
                    </Button>
                </MenuAction>
            ))}
        </div>
    );
}

/** Refetches the feed when a record of a configured plug-in entity changes.
 *  Plug-in entries are separate documents, so their content events carry their
 *  own hid (not the parent's) and the parent-scoped listener misses them. This
 *  resolves the plug-in entity's bundle name and entity name and subscribes to
 *  its content events (`["content", <bundle name>, <entity>]`). Renders nothing.
 *  A source whose entity the user holds no content right on (a quiet 403) is not
 *  in the feed either: no subscription then.
 *
 *  The entity keeps its bundle as a hid, but content events carry the bundle
 *  name. The bundle directory gives the name. Its strict lookup never hands a
 *  hid back, so without the right to read the bundle list nothing subscribes. */
function PluginChangeListener({ entityHid, onChange }: { entityHid: string; onChange: () => void }) {
    const { data: entity } = useConfiguration<IEntity>(isHidOrTempId(entityHid) ? `/entities/${entityHid}` : undefined, QUIET_FORBIDDEN);
    const { strictNameOf } = useBundleDirectory();
    const bundleName = strictNameOf(entity?.bundle) ?? "";
    const entityName = entity?.name ?? "";
    useSystemEvents(["content", bundleName, entityName], ["create", "update", "delete"], () => {
        if (bundleName && entityName) onChange();
    });
    return null;
}
