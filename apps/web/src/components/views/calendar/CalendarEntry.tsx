import type { CSSProperties, ReactElement } from "react";
import type { IDisplay, IEntity, IMenu, IValues } from "herp-types";
import { memo } from "react";
import Display from "../../displays/Display";
import { EntryContextMenu } from "../entryActions";
import { isOwnEntryClick } from "../entryClick";
import { useEntryOpen } from "../useEntryOpen";
import ViewKanbanItemActions from "../kanban/ViewKanbanItemActions";
import entryStyles from "../entryActions.module.css";
import styles from "./ViewCalendar.module.css";

/**
 * @file One entry of the calendar: a block in the time grid or a bar in the all-day band. It shows
 * the display of the view when there is room (a block of 45 minutes and more), else its title. Its
 * tooltip is the time text (decision 20), its colour comes as the CSS variable --entry-color. A
 * click chooses it for the record rail, a Cmd/Ctrl or middle click opens the first item action in a
 * new tab (or the record itself without one, decision 16b), a right click shows the item actions
 * (useEntryOpen, as in kanban and planner). The entry is memoized, the grid hands it plain props.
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
    hid: string;
    title: string;
    timeText: string;
    color?: string;
    /** "block" in the grid, "bar" in the band. */
    variant: "block" | "bar";
    /** The block is high enough for the display. */
    showDisplay?: boolean;
    continuesBefore?: boolean;
    continuesAfter?: boolean;
    /** Place and size, set by the grid. */
    style: CSSProperties;
    setup: ICalendarEntrySetup;
};

function CalendarEntry({ record, hid, title, timeText, color, variant, showDisplay, continuesBefore, continuesAfter, style, setup }: Props): ReactElement {
    const { entity, display, itemActions, editForm, disableActions } = setup;
    const { isSelected, onClick, onAuxClick, onMouseDown } = useEntryOpen(hid, { editForm, itemActions, openWithoutForm: true, recordInNewTab: true });
    const hasActions = !disableActions && !!itemActions && itemActions.length > 0;
    const colored = color ? { ...style, "--entry-color": color } as CSSProperties : style;
    return <EntryContextMenu actions={itemActions} item={record} disabled={disableActions}>
        <div className={entryStyles.contents}>
            <div
                className={variant === "bar" ? styles.bar : styles.entry}
                style={colored}
                title={`${title}\n${timeText}`}
                data-calendar-entry={hid}
                data-selected={isSelected ? "" : undefined}
                data-continues-before={continuesBefore ? "" : undefined}
                data-continues-after={continuesAfter ? "" : undefined}
                onClick={(event) => {
                    if (!isOwnEntryClick(event)) return;
                    onClick(event);
                }}
                onAuxClick={(event) => {
                    if (!isOwnEntryClick(event)) return;
                    onAuxClick(event);
                }}
                onMouseDown={onMouseDown}
            >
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

export default memo(CalendarEntry);
