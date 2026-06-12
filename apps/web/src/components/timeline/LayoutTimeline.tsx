import type { IBundle, IComment, IDisplay, IEntity, IField, IMenu, ISchema, ITimeline, ITimelineEntry, ITimelineSource, IUser, IValues, IVersion, VersionAction } from "herp-types";
import { useState, useRef, useEffect } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Avatar, Box, Button, Card, CardContent, Icon as MuiIcon, Skeleton, Stack, Typography } from "@mui/material";
import { menusAtom } from "../menus/MenuContext";
import MenuAction from "../menus/MenuAction";
import EditOutlined from "@mui/icons-material/EditOutlined";
import AddCircleOutline from "@mui/icons-material/AddCircleOutline";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import formatDistanceToNow from "date-fns/formatDistanceToNow";
import Axios from "axios";
import Config from "../../Config";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isValidHid } from "../../utils/helper";
import generateTemporaryHid from "../../utils/generateTemporaryHid";
import Form from "../forms/Form";
import Display from "../displays/Display";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import UserAvatar from "../user/UserAvatar";
import FieldDisplay from "../fields/FieldDisplay";
import { MarkdownRenderer } from "../fields/displayWidgets/string/FieldStringMarkdown";
import { useTimeline, useHostRecordHid } from "./useTimeline";
import { timelineHighlightAtom } from "./timelineHighlight";
import { parseChanges, changeKind, changeValueToString } from "./fieldChanges";

/** Field types whose display widget renders a value richer than plain text
 *  (tags/chips, resolved references, booleans, dates) — worth routing through
 *  FieldDisplay. Plain string/number stay as text. */
const RICH_FIELD_TYPES = new Set(["enumeration", "multiple", "reference", "referenceMultiple", "boolean", "date", "keyValue"]);

// Markdown input widget type — gives the comment composer the herp-expressions
// pill picker (links, field references, …).
const MARKDOWN_INPUT_WIDGET_TYPE = "FieldWidgetType.61e53d8783cb2a7fa58547c1";
const COMMENT_WIDGET_HID = generateTemporaryHid("FieldWidget");

/** Resolves a field path to its definition (from the target entity schema). */
type FieldOf = (path: string) => IField | undefined;

function relativeTime(ts: string): string {
    if (!ts) return "";
    try {
        return formatDistanceToNow(new Date(ts), { addSuffix: true });
    } catch {
        return "";
    }
}

function actionIcon(action: VersionAction) {
    const sx = { fontSize: 18 };
    if (action === "create") return <AddCircleOutline color="success" sx={sx} />;
    if (action === "delete") return <DeleteOutline color="error" sx={sx} />;
    return <EditOutlined color="action" sx={sx} />;
}

function actionVerb(action: VersionAction): string {
    if (action === "create") return "hat erstellt";
    if (action === "delete") return "hat gelöscht";
    return "hat geändert";
}

/**
 * LayoutTimeline — aggregated activity feed for the open content document,
 * rendered GitHub-style: a vertical rail on the left; comments as cards,
 * changes inline (no card). Config + parent come from form context, like
 * LayoutEmbedded. Plug-in entries render through their source's configured
 * Display (author-controlled appearance).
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
    const { data: fetchedFeed, isLoading, refetch } = useTimeline(configurationId, !feedOverride);
    const feed = feedOverride ? { data: feedOverride } : fetchedFeed;

    // Target entity → field definitions for the change lines (labels + display widgets).
    const targetHid = getHid(config?.target);
    const { data: entity } = useConfiguration<IEntity>(isValidHid(targetHid) ? `/entities/${targetHid}` : undefined);
    const fieldOf: FieldOf = (path) => entity?.fields?.[path as keyof typeof entity.fields] as IField | undefined;

    // Refresh when the open document changes (a version is written) or a comment
    // fires the timeline:refresh signal — even while staying in the form.
    useSystemEvents(["content"], ["create", "update", "delete"], (event) => {
        if (event.payload?.content === parentHid) refetch();
    });
    useSystemEvents(["timeline"], ["refresh"], (event) => {
        if (event.payload?.content === parentHid) refetch();
    });

    const commentsEnabled = config ? config.sources?.comments === true : true;

    if (!isValidHid(parentHid)) return null;

    // Backend returns newest-first; display oldest-top / newest-bottom.
    const entries = feed ? [...feed.data].reverse() : [];

    return (
        <Box sx={{ width: "100%" }}>
            {/* Plug-in records are separate documents — their content events carry
                their own hid, not the parent's, so the parent-scoped listener above
                misses them. One listener per plug-in source refetches on changes to
                that entity. */}
            {(config?.sources?.plugins ?? []).map((p) => (
                <PluginChangeListener key={String(p.entity)} entityHid={getHid(p.entity)} onChange={refetch} />
            ))}

            {isLoading && !feed && (
                <Stack spacing={1}>
                    {[0, 1, 2].map((i) => <Skeleton key={i} variant="rectangular" height={40} />)}
                </Stack>
            )}

            <TimelineRail>
                {entries.map((entry) => (
                    <TimelineEntry key={`${entry.source}:${entry.hid}`} entry={entry} config={config} fieldOf={fieldOf} />
                ))}
            </TimelineRail>

            <TimelineActions actions={config?.actions} item={{ _hid: parentHid } as IValues} />

            {commentsEnabled && (
                <Box sx={{ mt: 1.5, pl: 5 }}>
                    <CommentInput parentHid={parentHid} onPosted={() => refetch()} />
                </Box>
            )}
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


/** Vertical rail behind the entries; each row places its marker on the line. */
function TimelineRail({ children }: { children: React.ReactNode }) {
    return (
        <Box sx={{ position: "relative" }}>
            <Box sx={{ position: "absolute", left: 15, top: 6, bottom: 6, width: "2px", bgcolor: "divider", zIndex: 0 }} />
            <Stack spacing={1.5} sx={{ position: "relative", zIndex: 1 }}>{children}</Stack>
        </Box>
    );
}

/** Fixed-width rail gutter holding a marker centred on the line. The marker's
 *  paper background masks the line behind it. */
function RailMarker({ children }: { children: React.ReactNode }) {
    return (
        <Box sx={{ width: 32, flexShrink: 0, display: "flex", justifyContent: "center" }}>
            <Box sx={{ bgcolor: "background.paper", borderRadius: "50%", display: "flex", p: 0.25 }}>
                {children}
            </Box>
        </Box>
    );
}


function TimelineEntry({ entry, config, fieldOf }: { entry: ITimelineEntry; config?: ITimeline; fieldOf: FieldOf }) {
    const highlight = useAtomValue(timelineHighlightAtom);
    const setHighlight = useSetAtom(timelineHighlightAtom);
    const ref = useRef<HTMLDivElement>(null);
    const isHighlight = !!entry.hid && entry.hid === highlight;

    // When this entry is the deep-link target, scroll it into view and flash it,
    // then clear the highlight so it doesn't re-trigger.
    useEffect(() => {
        if (!isHighlight) return;
        ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        const tid = setTimeout(() => setHighlight(""), 2000);
        return () => clearTimeout(tid);
    }, [isHighlight, setHighlight]);

    const row = entry.source === "version"
        ? <ChangeRow version={entry.data as unknown as IVersion} ts={entry.ts} fieldOf={fieldOf} />
        : entry.source === "comment"
            ? <CommentRow comment={entry.data as unknown as IComment} ts={entry.ts} />
            : <PluginRow source={(config?.sources?.plugins ?? []).find((p) => getHid(p.entity) === entry.source)} values={entry.data} ts={entry.ts} />;

    return (
        <Box
            ref={ref}
            sx={isHighlight ? {
                borderRadius: 1,
                animation: "timelineFlash 1.8s ease-out",
                "@keyframes timelineFlash": {
                    "0%": { backgroundColor: "warning.light" },
                    "100%": { backgroundColor: "transparent" },
                },
            } : undefined}
        >
            {row}
        </Box>
    );
}


/** Render a change value through the field's display widget for rich types
 *  (tags, references, booleans, dates); plain text otherwise. */
function ChangeValue({ field, value }: { field?: IField; value: unknown }) {
    if (value === undefined || value === null || value === "") return <Box component="em" sx={{ opacity: 0.6 }}>—</Box>;
    if (field?.fieldType && RICH_FIELD_TYPES.has(field.fieldType)) {
        return (
            <Box component="span" sx={{ display: "inline-flex", alignItems: "center", verticalAlign: "middle" }}>
                <FieldDisplay
                    field={field}
                    value={value}
                    widget={field.defaultDisplayWidget as never}
                    display={{ displayLabel: "disable" } as never}
                />
            </Box>
        );
    }
    return <>{changeValueToString(value)}</>;
}


/** A change (version) entry — inline, no card, action icon on the rail. */
function ChangeRow({ version, ts, fieldOf }: { version: IVersion; ts: string; fieldOf: FieldOf }) {
    const changes = parseChanges(version);
    const actor = getHid(version.createdBy) || String(version.createdBy ?? "");
    return (
        <Stack direction="row" spacing={1} alignItems="flex-start">
            <RailMarker>{actionIcon(version.action)}</RailMarker>
            <Box sx={{ flex: 1, minWidth: 0, pt: 0.25 }}>
                <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                    <UserAvatarById hid={actor} size={20} />
                    <UserNameById hid={actor} />
                    <Typography variant="body2" color="text.secondary">{actionVerb(version.action)}</Typography>
                    <Typography variant="caption" color="text.secondary">· {relativeTime(ts)}</Typography>
                </Stack>
                {changes.map((change, i) => {
                    const kind = changeKind(change);
                    const field = fieldOf(change.path);
                    const label = field?.label ?? change.path;
                    return (
                        <Box key={i} sx={{ ml: 3.5, display: "flex", gap: 0.5, flexWrap: "wrap", alignItems: "center", typography: "body2", color: "text.secondary" }}>
                            <b>{label}</b>:
                            {kind === "set" && <ChangeValue field={field} value={change.after} />}
                            {kind === "cleared" && <Box component="em" sx={{ opacity: 0.6 }}>geleert</Box>}
                            {kind === "changed" && (
                                <>
                                    <ChangeValue field={field} value={change.before} />
                                    <span>→</span>
                                    <ChangeValue field={field} value={change.after} />
                                </>
                            )}
                        </Box>
                    );
                })}
            </Box>
        </Stack>
    );
}


/** A comment entry — avatar on the rail, body in a card. */
function CommentRow({ comment, ts }: { comment: IComment; ts: string }) {
    const actor = getHid(comment.createdBy) || String(comment.createdBy ?? "");
    return (
        <Stack direction="row" spacing={1} alignItems="flex-start">
            <RailMarker><UserAvatarById hid={actor} size={26} /></RailMarker>
            <Card variant="outlined" sx={{ flex: 1, minWidth: 0 }}>
                <CardContent sx={{ py: 1, "&:last-child": { pb: 1 } }}>
                    <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 0.5 }}>
                        <UserNameById hid={actor} />
                        <Typography variant="caption" color="text.secondary">hat kommentiert · {relativeTime(ts)}</Typography>
                    </Stack>
                    {comment.body ? <MarkdownRenderer>{String(comment.body)}</MarkdownRenderer> : null}
                </CardContent>
            </Card>
        </Stack>
    );
}


/** A plug-in entry — the source's configured icon on the rail (distinct from
 *  comments, which show the author avatar), the source's Display in a card. Any
 *  user/avatar is the Display's concern, not the rail. */
function PluginRow({ source, values, ts }: { source?: ITimelineSource; values: IValues; ts: string }) {
    const displayHid = source ? getHid(source.display) : "";
    const { data: displayDoc } = useConfiguration<IDisplay>(isValidHid(displayHid) ? `/displays/${displayHid}` : undefined);
    const actor = getHid((values as { createdBy?: unknown }).createdBy) || String((values as { createdBy?: unknown }).createdBy ?? "");
    return (
        <Stack direction="row" spacing={1} alignItems="flex-start">
            <RailMarker><MuiIcon fontSize="small" color="action">{source?.icon || "extension"}</MuiIcon></RailMarker>
            <Card variant="outlined" sx={{ flex: 1, minWidth: 0 }}>
                <CardContent sx={{ py: 1, "&:last-child": { pb: 1 } }}>
                    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" sx={{ mb: 0.5 }}>
                        {source?.label && <Typography variant="body2" sx={{ fontWeight: 500 }}>{source.label}</Typography>}
                        {isValidHid(actor) && <>
                            <Typography variant="body2" color="text.secondary">von</Typography>
                            <UserAvatarById hid={actor} size={20} />
                            <UserNameById hid={actor} />
                        </>}
                        <Typography variant="caption" color="text.secondary">· {relativeTime(ts)}</Typography>
                    </Stack>
                    {displayDoc
                        ? <Display schema={displayDoc.entity.fields as unknown as ISchema} values={values} layouts={displayDoc.layouts} />
                        : <Skeleton variant="rectangular" height={32} />}
                </CardContent>
            </Card>
        </Stack>
    );
}


/** User avatar by hid (react-query caches; entries by the same author share the fetch). */
function UserAvatarById({ hid, size }: { hid: string; size: number }) {
    const { data: user } = useConfiguration<IValues>(isValidHid(hid) ? `/content/system/users/${hid}` : undefined);
    const initial = ((user?.realName as string) || (user?.username as string) || hid || "?").charAt(0).toUpperCase();
    return user?.realName
        ? <UserAvatar user={user as unknown as IUser} sx={{ width: size, height: size, fontSize: size / 2 }} />
        : <Avatar sx={{ width: size, height: size, fontSize: size / 2 }}>{initial}</Avatar>;
}

/** User display name by hid. */
function UserNameById({ hid }: { hid: string }) {
    const { data: user } = useConfiguration<IValues>(isValidHid(hid) ? `/content/system/users/${hid}` : undefined);
    const name = (user?.realName as string) || (user?.username as string) || hid;
    return <Typography variant="body2" sx={{ fontWeight: 500 }}>{name}</Typography>;
}


const COMMENT_FORM_HID = generateTemporaryHid("Form");
const COMMENT_FIELD_HID = generateTemporaryHid("Field__string");

/** Comment composer: a single markdown field <Form>; on submit POSTs and refreshes. */
function CommentInput({ parentHid, onPosted }: { parentHid: string; onPosted: () => void }) {
    const [formKey, setFormKey] = useState(0); // remount to clear after submit

    const schema: ISchema = {
        body: {
            _hid: COMMENT_FIELD_HID,
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "body",
            label: "Add a comment",
            // Enable @-mentions in the comment composer (off everywhere else).
            // `store` keeps the raw {{mention(...)}} template for the backend scan
            // + @username rendering.
            expressions: { mode: "store", allowed: ["mention"] },
            defaultInputWidget: {
                _hid: COMMENT_WIDGET_HID,
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "commentMarkdown",
                forField: COMMENT_FIELD_HID,
                widgetType: MARKDOWN_INPUT_WIDGET_TYPE,
                configuration: {},
            },
        } as unknown as ISchema[string],
    };

    return (
        <Form
            key={formKey}
            hid={COMMENT_FORM_HID}
            name="timelineComment"
            schema={schema}
            values={{ _hid: "", body: "" } as IValues}
            onSubmit={async (values: IValues) => {
                const body = String((values as { body?: unknown }).body ?? "").trim();
                if (!body) return;
                await Axios.post(`${Config.backend_uri}/comments/${parentHid}`, { body });
                setFormKey((k) => k + 1);
                onPosted();
            }}
        />
    );
}
