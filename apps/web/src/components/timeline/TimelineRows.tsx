import type { IComment, IDisplay, IField, ISchema, ITimeline, ITimelineEntry, ITimelineSource, IValues, IVersion } from "herp-types";
import { useMemo, useRef, useEffect, type Ref } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { ActivityItem, Skeleton } from "herp-ui";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isHidOrTempId } from "../../utils/helper";
import Display from "../displays/Display";
import FieldDisplay from "../fields/FieldDisplay";
import { rendersDocument } from "../fields/displayWidgets";
import { MarkdownRenderer } from "../fields/displayWidgets/string/FieldStringMarkdown";
import T from "../translation/Translation";
import { timelineHighlightAtom } from "./timelineHighlight";
import { parseChanges, changeKind, changeValueToString, compactChangeText, isDocumentValue, type ResolveChangeField } from "./fieldChanges";
import { RelativeTime, UserNameById, actionIconName, actionVerb } from "./timelineShared";
import styles from "./TimelineRows.module.css";
import TimelineEntryActions from "./TimelineEntryActions";

/**
 * @file The rows of a timeline as herp-ui ActivityItems (designer, 2026-11-12: the board's look): an
 * icon of the kind and one line "who did what · when" in the body size, the time muted (designer,
 * 2026-11-12: one line, one font size). A row shows a version change (who did
 * what, then field-wise change lines), a comment (its markdown) or a plug-in entry, drawn with the
 * display of its source (with that display's host defaults); the actions of that display run on the
 * record of the entry. The deep-link target scrolls into view and flashes.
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
    const ref = useRef<HTMLLIElement>(null);
    const isHighlight = !!entry.hid && entry.hid === highlight;

    useEffect(() => {
        if (!isHighlight) return;
        ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        const tid = setTimeout(() => setHighlight(""), 2000);
        return () => clearTimeout(tid);
    }, [isHighlight, setHighlight]);

    const rowProps = { rowRef: ref, className: isHighlight ? styles.highlight : undefined };
    if (entry.source === "version") {
        return <ChangeRow {...rowProps} version={entry.data as unknown as IVersion} ts={entry.ts} dateKey={dateKey} resolveChange={resolveChange} />;
    }
    if (entry.source === "comment") {
        return <CommentRow {...rowProps} comment={entry.data as unknown as IComment} ts={entry.ts} dateKey={dateKey} />;
    }
    return <PluginRow {...rowProps} source={(config?.sources?.plugins ?? []).find((p) => getHid(p.entity) === entry.source)} values={entry.data} ts={entry.ts} dateKey={dateKey} />;
}

/** What every row takes from TimelineEntry: the scroll target and the flash. */
type RowProps = { rowRef: Ref<HTMLLIElement>; className?: string };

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
    if (value === undefined || value === null || value === "") return <em className={styles.muted}>—</em>;
    // A whole embedded document — an added or removed list entry — is summed up
    // in one line; its display widget would render the document's full layout.
    if (isDocumentValue(value)) return <>{compactChangeText(value)}</>;
    if (!field) return <>{changeValueToString(value)}</>;
    return (
        <span className={styles.value}>
            {/* No `widget` prop: FieldDisplay falls back to the field's own
                defaultDisplayWidget, which inlineField has already vetted. */}
            <FieldDisplay
                field={inlineField(field)}
                value={value}
                display={{ displayLabel: "disable" } as never}
            />
        </span>
    );
}

/** A change (version) entry: who did what, then one line per changed field. */
function ChangeRow({ version, ts, resolveChange, dateKey, rowRef, className }: { version: IVersion; ts: string; resolveChange: ResolveChangeField; dateKey?: string } & RowProps) {
    const changes = useMemo(() => parseChanges(version), [version]);
    const actor = getHid(version.createdBy) || String(version.createdBy ?? "");
    return (
        <ActivityItem ref={rowRef} className={className} icon={actionIconName(version.action)}>
            <span className={styles.headline}>
                <UserNameById hid={actor} /> <T>{actionVerb(version.action)}</T>
                <span className={styles.when}> · <RelativeTime ts={ts} storageKey={dateKey} /></span>
            </span>
            {changes.length > 0 && <span className={styles.changes}>
                {changes.map((change, i) => {
                    const kind = changeKind(change);
                    const { field, label } = resolveChange(change.path);
                    return (
                        <span key={i} className={styles.change}>
                            <span className={styles.changeLabel}>{label}:</span>
                            {kind === "set" && <ChangeValue field={field} value={change.after} />}
                            {kind === "cleared" && <em className={styles.muted}><T>cleared</T></em>}
                            {kind === "hidden" && <em className={styles.muted}><T>changed (hidden)</T></em>}
                            {kind === "changed" && (
                                <>
                                    <ChangeValue field={field} value={change.before} />
                                    <span aria-hidden="true">→</span>
                                    <ChangeValue field={field} value={change.after} />
                                </>
                            )}
                        </span>
                    );
                })}
            </span>}
        </ActivityItem>
    );
}

/** A comment entry: its markdown; who and when in the meta line. */
function CommentRow({ comment, ts, dateKey, rowRef, className }: { comment: IComment; ts: string; dateKey?: string } & RowProps) {
    const actor = getHid(comment.createdBy) || String(comment.createdBy ?? "");
    return (
        <ActivityItem ref={rowRef} className={className} icon="chat_bubble_outline">
            <span className={styles.headline}>
                <UserNameById hid={actor} /> <T>commented</T>
                <span className={styles.when}> · <RelativeTime ts={ts} storageKey={dateKey} /></span>
            </span>
            {comment.body ? <span className={styles.comment}><MarkdownRenderer>{String(comment.body)}</MarkdownRenderer></span> : null}
        </ActivityItem>
    );
}

/** A plug-in entry — the source's configured icon on the rail (distinct from
 *  comments, which show the author avatar), the source's Display in a card. Any
 *  user/avatar is the Display's concern, not the rail. The display's actions sit
 *  at the end of the entry's header and act on the entry's record, as they act
 *  on the shown record in a display page's section header. */
function PluginRow({ source, values, ts, dateKey, rowRef, className }: { source?: ITimelineSource; values: IValues; ts: string; dateKey?: string } & RowProps) {
    const displayHid = source ? getHid(source.display) : "";
    const { data: displayDoc } = useConfiguration<IDisplay>(isHidOrTempId(displayHid) ? `/displays/${displayHid}` : undefined);
    const actor = getHid((values as { createdBy?: unknown }).createdBy) || String((values as { createdBy?: unknown }).createdBy ?? "");
    return (
        <ActivityItem
            ref={rowRef}
            className={className}
            icon={source?.icon || "extension"}
        >
            <span className={styles.pluginHead}>
                <span className={styles.headline}>
                    {source?.label && <span className={styles.strong}>{source.label}</span>}
                    {isHidOrTempId(actor) && <> <T>by</T> <UserNameById hid={actor} /></>}
                    <span className={styles.when}> · <RelativeTime ts={ts} storageKey={dateKey} /></span>
                </span>
                {displayDoc && <TimelineEntryActions actions={displayDoc.actions} item={values} schema={displayDoc.entity.fields as unknown as ISchema} />}
            </span>
            {displayDoc
                ? <Display schema={displayDoc.entity.fields as unknown as ISchema} values={values} layouts={displayDoc.layouts} defaultFieldDesign={displayDoc.defaultFieldDesign} defaultLabelPlacement={displayDoc.defaultLabelPlacement} />
                : <Skeleton variant="rectangular" height={32} />}
        </ActivityItem>
    );
}
