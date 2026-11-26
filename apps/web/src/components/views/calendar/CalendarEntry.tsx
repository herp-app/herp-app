import type { CSSProperties, ReactElement } from "react";
import type { IDisplay, IEntity, IMenu, IValues } from "herp-types";
import { memo, useRef } from "react";
import Display from "../../displays/Display";
import { EntryContextMenu } from "../entryActions";
import { isOwnEntryClick } from "../entryClick";
import { useEntryOpen } from "../useEntryOpen";
import ViewKanbanItemActions from "../kanban/ViewKanbanItemActions";
import entryStyles from "../entryActions.module.css";
import CalendarDragSource, { useCalendarDragStart } from "./CalendarDragSource";
import { CALENDAR_DRAFT_HID } from "./calendarTypes";
import { useCalendarDragState } from "./CalendarDndContext";
import styles from "./ViewCalendar.module.css";

/**
 * @file One entry of the calendar: a block in the time grid, a bar in the all-day band or the month,
 * or a line with a colour dot and its time in the month and the agenda (decision 19). A block shows
 * the display of the view when there is room (a block of 45 minutes and more), else its title. Its
 * tooltip is the time text (decision 20), its colour comes as the CSS variable --entry-color. A
 * click chooses it for the record rail, a Cmd/Ctrl or middle click opens the first item action in a
 * new tab (or the record itself without one, decision 16b), a right click shows the item actions
 * (useEntryOpen, as in kanban and planner). The entry is memoized, the grid hands it plain props.
 * In an editable calendar the whole entry drags (CalendarDndContext), and a block resizes at its
 * bottom edge, a bar at its right end. The dragged entry is dimmed, the calendar draws where it
 * would land.
 */

/** What every entry of a calendar shares. */
export interface ICalendarEntrySetup {
    entity: IEntity;
    display?: IDisplay;
    itemActions?: Array<IMenu>;
    editForm?: unknown;
    /** The view hides its actions, e.g. inside a picker. */
    disableActions?: boolean;
}

type Props = {
    record: IValues;
    /** The occurrence id, unique in the calendar. */
    id: string;
    /** Tells the parts of one entry apart (an entry over midnight has one per day), for the drag ids. */
    partKey?: string;
    hid: string;
    title: string;
    timeText: string;
    color?: string;
    /** "block" in the grid, "bar" in a band, "line" in the month and the agenda. */
    variant: "block" | "bar" | "line";
    /** The time a line shows before the title, e.g. "09:00" or "09:00–09:30". */
    label?: string;
    /** The block is high enough for the display. */
    showDisplay?: boolean;
    continuesBefore?: boolean;
    continuesAfter?: boolean;
    /** The entry can be dragged when the calendar allows it. False in the agenda. Default true. */
    draggable?: boolean;
    /** The entry can be resized at its edge (a time kind with an end, a part that ends on this day). */
    resizable?: boolean;
    /** Place and size, set by the grid. */
    style?: CSSProperties;
    setup: ICalendarEntrySetup;
};

const CLASS_OF: Record<Props["variant"], string> = { block: styles.entry, bar: styles.bar, line: styles.line };

function CalendarEntry({ record, id, partKey = "", hid, title, timeText, color, variant, label, showDisplay, continuesBefore, continuesAfter, draggable = true, resizable = false, style, setup }: Props): ReactElement {
    const { entity, display, itemActions, editForm, disableActions } = setup;
    const dragState = useCalendarDragState();
    // the draft of a new entry only shows where it will be, it does not drag and opens nothing
    const draft = hid === CALENDAR_DRAFT_HID;
    const canDrag = draggable && !draft && dragState.enabled && !disableActions;
    const canResize = canDrag && resizable && variant !== "line";
    const entryRef = useRef<HTMLDivElement>(null);
    const edgeRef = useRef<HTMLSpanElement>(null);
    const move = useCalendarDragStart();
    const resize = useCalendarDragStart();
    const { isSelected, onClick, onAuxClick, onMouseDown } = useEntryOpen(hid, { editForm, itemActions, openWithoutForm: true, recordInNewTab: true });
    const hasActions = !disableActions && !draft && !!itemActions && itemActions.length > 0;
    const colored = color ? { ...style, "--entry-color": color } as CSSProperties : style;

    return <EntryContextMenu actions={itemActions} item={record} disabled={disableActions || draft}>
        <div className={entryStyles.contents}>
            <div
                ref={entryRef}
                className={CLASS_OF[variant]}
                style={colored}
                title={`${title}\n${timeText}`}
                data-calendar-entry={hid}
                data-selected={isSelected ? "" : undefined}
                data-continues-before={continuesBefore ? "" : undefined}
                data-continues-after={continuesAfter ? "" : undefined}
                data-dragging={dragState.draggedId === id ? "" : undefined}
                data-calendar-draft={draft ? "" : undefined}
                data-draggable={canDrag ? "" : undefined}
                onPointerDown={canDrag ? move.onPointerDown : undefined}
                onTouchStart={canDrag ? move.onTouchStart : undefined}
                onClick={(event) => {
                    if (draft || !isOwnEntryClick(event)) return;
                    onClick(event);
                }}
                onAuxClick={(event) => {
                    if (draft || !isOwnEntryClick(event)) return;
                    onAuxClick(event);
                }}
                onMouseDown={onMouseDown}
            >
                {canDrag && <CalendarDragSource dragId={`move:${id}:${partKey}`} data={{ type: "move", id, hid }} nodeRef={entryRef} startRef={move.startRef} />}
                {canResize && <span
                    ref={edgeRef}
                    className={variant === "bar" ? styles.resizeEnd : styles.resizeBottom}
                    data-calendar-resize=""
                    onPointerDown={(event) => {
                        event.stopPropagation();
                        resize.onPointerDown(event);
                    }}
                    onTouchStart={(event) => {
                        event.stopPropagation();
                        resize.onTouchStart(event);
                    }}
                />}
                {canResize && <CalendarDragSource dragId={`resize:${id}:${partKey}`} data={{ type: "resize", id, hid }} nodeRef={edgeRef} startRef={resize.startRef} />}
                {variant === "line" && <span className={styles.dot} />}
                {variant === "line" && label && <span className={styles.lineTime}>{label}</span>}
                {showDisplay && display
                    ? <div className={styles.entryDisplay}>
                        <Display schema={entity.fields} values={record} layouts={display.layouts} defaultLabelPlacement={display.defaultLabelPlacement} />
                    </div>
                    : <span className={styles.entryTitle}>{title}</span>}
                {hasActions && variant === "block" && showDisplay && <span className={styles.entryActions}>
                    <ViewKanbanItemActions actions={itemActions} item={record} size="small" />
                </span>}
            </div>
        </div>
    </EntryContextMenu>;
}

/** Props are equal when they are the same, a style object when its values are the same (the grid builds it anew). */
function sameProps(before: Props, after: Props): boolean {
    for (const key of Object.keys({ ...before, ...after }) as Array<keyof Props>) {
        if (key === "style") {
            const a = before.style ?? {};
            const b = after.style ?? {};
            const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof typeof a>;
            for (const styleKey of keys) if (a[styleKey] !== b[styleKey]) return false;
        } else if (before[key] !== after[key]) {
            return false;
        }
    }
    return true;
}

export default memo(CalendarEntry, sameProps);
