import type { IComment, IDisplay, IField, ISchema, ITimeline, ITimelineEntry, ITimelineSource, IValues, IVersion } from "herp-types";
import { useMemo, useRef, useEffect } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Box, Card, CardContent, Icon as MuiIcon, Skeleton, Stack, Typography } from "@mui/material";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isHidOrTempId } from "../../utils/helper";
import Display from "../displays/Display";
import FieldDisplay from "../fields/FieldDisplay";
import { rendersDocument } from "../fields/displayWidgets";
import { MarkdownRenderer } from "../fields/displayWidgets/string/FieldStringMarkdown";
import T from "../translation/Translation";
import { timelineHighlightAtom } from "./timelineHighlight";
import { parseChanges, changeKind, changeValueToString, compactChangeText, isDocumentValue, type ResolveChangeField } from "./fieldChanges";
import { RailMarker, RelativeTime, UserAvatarById, UserNameById, actionIcon, actionVerb } from "./timelineShared";
import TimelineEntryActions from "./TimelineEntryActions";

/**
 * @file The rows of a timeline. A row shows a version change (field-wise change lines), a comment or
 * a plug-in entry. A plug-in entry is drawn with the display of its source (with that display's host
 * defaults). The actions of that display run on the record of the entry.
 */

/**
 * Renders one timeline entry, dispatched by source (version change / comment /
 * plug-in). When the entry is the deep-link target it scrolls into view and
 * flashes, then clears the highlight so it doesn't re-trigger.
 */
export default function TimelineEntry({ entry, config, resolveChange }: { entry: ITimelineEntry; config?: ITimeline; resolveChange: ResolveChangeField }) {
    const highlight = useAtomValue(timelineHighlightAtom);
    // The date mode switch is remembered per timeline (see RelativeTime).
    const dateKey = config?._hid ? `timeline:${getHid(config._hid)}` : undefined;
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
        ? <ChangeRow version={entry.data as unknown as IVersion} ts={entry.ts} dateKey={dateKey} resolveChange={resolveChange} />
        : entry.source === "comment"
            ? <CommentRow comment={entry.data as unknown as IComment} ts={entry.ts} dateKey={dateKey} />
            : <PluginRow source={(config?.sources?.plugins ?? []).find((p) => getHid(p.entity) === entry.source)} values={entry.data} ts={entry.ts} dateKey={dateKey} />;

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

/** A change line has room for one value, not for a record: when the field's
 *  configured display widget renders a whole document — "Display Content" on a
 *  reference, for instance — it is dropped, so the field type's own widget
 *  takes over and resolves the reference to its label. */
function inlineField(field: IField): IField {
    const widget = field.defaultDisplayWidget;
    const widgetType = widget && typeof widget === "object" ? getHid(widget.widgetType) : "";
    return rendersDocument(widgetType) ? { ...field, defaultDisplayWidget: undefined } : field;
}

/** Render a change value through its field's display widget, so a value reads
 *  the same as in the form (units, enumeration labels, resolved references). */
function ChangeValue({ field, value }: { field?: IField; value: unknown }) {
    if (value === undefined || value === null || value === "") return <Box component="em" sx={{ opacity: 0.6 }}>—</Box>;
    // A whole embedded document — an added or removed list entry — is summed up
    // in one line; its display widget would render the document's full layout.
    if (isDocumentValue(value)) return <>{compactChangeText(value)}</>;
    if (!field) return <>{changeValueToString(value)}</>;
    return (
        <Box component="span" sx={{ display: "inline-flex", alignItems: "center", verticalAlign: "middle" }}>
            {/* No `widget` prop: FieldDisplay falls back to the field's own
                defaultDisplayWidget, which inlineField has already vetted. */}
            <FieldDisplay
                field={inlineField(field)}
                value={value}
                display={{ displayLabel: "disable" } as never}
            />
        </Box>
    );
}

/** A change (version) entry — inline, no card, action icon on the rail. */
function ChangeRow({ version, ts, resolveChange, dateKey }: { version: IVersion; ts: string; resolveChange: ResolveChangeField; dateKey?: string }) {
    const changes = useMemo(() => parseChanges(version), [version]);
    const actor = getHid(version.createdBy) || String(version.createdBy ?? "");
    return (
        <Stack direction="row" spacing={1} alignItems="flex-start">
            <RailMarker>{actionIcon(version.action)}</RailMarker>
            <Box sx={{ flex: 1, minWidth: 0, pt: 0.25 }}>
                <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                    <UserAvatarById hid={actor} size={20} />
                    <UserNameById hid={actor} />
                    <Typography variant="body2" color="text.secondary"><T>{actionVerb(version.action)}</T></Typography>
                    <Typography variant="caption" color="text.secondary">· <RelativeTime ts={ts} storageKey={dateKey} /></Typography>
                </Stack>
                {changes.map((change, i) => {
                    const kind = changeKind(change);
                    const { field, label } = resolveChange(change.path);
                    return (
                        <Box key={i} sx={{ ml: 3.5, display: "flex", gap: 0.5, flexWrap: "wrap", alignItems: "center", typography: "body2", color: "text.secondary" }}>
                            <b>{label}</b>:
                            {kind === "set" && <ChangeValue field={field} value={change.after} />}
                            {kind === "cleared" && <Box component="em" sx={{ opacity: 0.6 }}><T>cleared</T></Box>}
                            {kind === "hidden" && <Box component="em" sx={{ opacity: 0.6 }}><T>changed (hidden)</T></Box>}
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
function CommentRow({ comment, ts, dateKey }: { comment: IComment; ts: string; dateKey?: string }) {
    const actor = getHid(comment.createdBy) || String(comment.createdBy ?? "");
    return (
        <Stack direction="row" spacing={1} alignItems="flex-start">
            <RailMarker><UserAvatarById hid={actor} size={26} /></RailMarker>
            <Card variant="outlined" sx={{ flex: 1, minWidth: 0 }}>
                <CardContent sx={{ py: 1, "&:last-child": { pb: 1 } }}>
                    <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 0.5 }}>
                        <UserNameById hid={actor} />
                        <Typography variant="caption" color="text.secondary"><T>commented</T> · <RelativeTime ts={ts} storageKey={dateKey} /></Typography>
                    </Stack>
                    {comment.body ? <MarkdownRenderer>{String(comment.body)}</MarkdownRenderer> : null}
                </CardContent>
            </Card>
        </Stack>
    );
}

/** A plug-in entry — the source's configured icon on the rail (distinct from
 *  comments, which show the author avatar), the source's Display in a card. Any
 *  user/avatar is the Display's concern, not the rail. The display's actions sit
 *  at the end of the entry's header and act on the entry's record, as they act
 *  on the shown record in a display page's section header. */
function PluginRow({ source, values, ts, dateKey }: { source?: ITimelineSource; values: IValues; ts: string; dateKey?: string }) {
    const displayHid = source ? getHid(source.display) : "";
    const { data: displayDoc } = useConfiguration<IDisplay>(isHidOrTempId(displayHid) ? `/displays/${displayHid}` : undefined);
    const actor = getHid((values as { createdBy?: unknown }).createdBy) || String((values as { createdBy?: unknown }).createdBy ?? "");
    return (
        <Stack direction="row" spacing={1} alignItems="flex-start">
            <RailMarker><MuiIcon fontSize="small" color="action">{source?.icon || "extension"}</MuiIcon></RailMarker>
            <Card variant="outlined" sx={{ flex: 1, minWidth: 0 }}>
                <CardContent sx={{ py: 1, "&:last-child": { pb: 1 } }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
                        <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" sx={{ flex: 1, minWidth: 0 }}>
                            {source?.label && <Typography variant="body2" sx={{ fontWeight: 500 }}>{source.label}</Typography>}
                            {isHidOrTempId(actor) && <>
                                <Typography variant="body2" color="text.secondary"><T>by</T></Typography>
                                <UserAvatarById hid={actor} size={20} />
                                <UserNameById hid={actor} />
                            </>}
                            <Typography variant="caption" color="text.secondary">· <RelativeTime ts={ts} storageKey={dateKey} /></Typography>
                        </Stack>
                        {displayDoc && <TimelineEntryActions actions={displayDoc.actions} item={values} schema={displayDoc.entity.fields as unknown as ISchema} />}
                    </Box>
                    {displayDoc
                        ? <Display schema={displayDoc.entity.fields as unknown as ISchema} values={values} layouts={displayDoc.layouts} defaultFieldDesign={displayDoc.defaultFieldDesign} defaultLabelPlacement={displayDoc.defaultLabelPlacement} />
                        : <Skeleton variant="rectangular" height={32} />}
                </CardContent>
            </Card>
        </Stack>
    );
}
