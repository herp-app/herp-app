import type { IComment, IDisplay, IField, ISchema, ITimeline, ITimelineEntry, ITimelineSource, IValues, IVersion } from "herp-types";
import { useRef, useEffect } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Box, Card, CardContent, Icon as MuiIcon, Skeleton, Stack, Typography } from "@mui/material";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isValidHid } from "../../utils/helper";
import Display from "../displays/Display";
import FieldDisplay from "../fields/FieldDisplay";
import { MarkdownRenderer } from "../fields/displayWidgets/string/FieldStringMarkdown";
import T from "../translation/Translation";
import { timelineHighlightAtom } from "./timelineHighlight";
import { parseChanges, changeKind, changeValueToString } from "./fieldChanges";
import { useT } from "../translation/Translation";
import { RICH_FIELD_TYPES, RailMarker, RelativeTime, UserAvatarById, UserNameById, actionIcon, actionVerb, type FieldOf } from "./timelineShared";

/**
 * Renders one timeline entry, dispatched by source (version change / comment /
 * plug-in). When the entry is the deep-link target it scrolls into view and
 * flashes, then clears the highlight so it doesn't re-trigger.
 */
export default function TimelineEntry({ entry, config, fieldOf }: { entry: ITimelineEntry; config?: ITimeline; fieldOf: FieldOf }) {
    const highlight = useAtomValue(timelineHighlightAtom);
    const setHighlight = useSetAtom(timelineHighlightAtom);
    const ref = useRef<HTMLDivElement>(null);
    const isHighlight = !!entry.hid && entry.hid === highlight;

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
    const t = useT();
    const changes = parseChanges(version);
    const actor = getHid(version.createdBy) || String(version.createdBy ?? "");
    return (
        <Stack direction="row" spacing={1} alignItems="flex-start">
            <RailMarker>{actionIcon(version.action)}</RailMarker>
            <Box sx={{ flex: 1, minWidth: 0, pt: 0.25 }}>
                <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                    <UserAvatarById hid={actor} size={20} />
                    <UserNameById hid={actor} />
                    <Typography variant="body2" color="text.secondary"><T>{actionVerb(version.action)}</T></Typography>
                    <Typography variant="caption" color="text.secondary">· <RelativeTime ts={ts} /></Typography>
                </Stack>
                {changes.map((change, i) => {
                    const kind = changeKind(change);
                    const field = fieldOf(change.path);
                    const label = field?.label ? t(field.label) : change.path;
                    return (
                        <Box key={i} sx={{ ml: 3.5, display: "flex", gap: 0.5, flexWrap: "wrap", alignItems: "center", typography: "body2", color: "text.secondary" }}>
                            <b>{label}</b>:
                            {kind === "set" && <ChangeValue field={field} value={change.after} />}
                            {kind === "cleared" && <Box component="em" sx={{ opacity: 0.6 }}><T>cleared</T></Box>}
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
                        <Typography variant="caption" color="text.secondary"><T>commented</T> · <RelativeTime ts={ts} /></Typography>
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
                            <Typography variant="body2" color="text.secondary"><T>by</T></Typography>
                            <UserAvatarById hid={actor} size={20} />
                            <UserNameById hid={actor} />
                        </>}
                        <Typography variant="caption" color="text.secondary">· <RelativeTime ts={ts} /></Typography>
                    </Stack>
                    {displayDoc
                        ? <Display schema={displayDoc.entity.fields as unknown as ISchema} values={values} layouts={displayDoc.layouts} display={{ _hid: "", fieldDesign: displayDoc.defaultFieldDesign }} />
                        : <Skeleton variant="rectangular" height={32} />}
                </CardContent>
            </Card>
        </Stack>
    );
}
