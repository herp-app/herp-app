import type { IDisplay, IEntity, IMenu, IValues } from "herp-types";
import type { ReactElement } from "react";
import type { PlannerDragData } from "./insertionIndex";
import { memo, useRef } from "react";
import { Icon, Tooltip } from "herp-ui";
import Display from "../../displays/Display";
import { useT } from "../../translation/Translation";
import { getHid } from "../../../utils/helper";
import { EntryContextMenu } from "../entryActions";
import { isOwnEntryClick } from "../entryClick";
import ViewKanbanItemActions from "../kanban/ViewKanbanItemActions";
import SelectionControl from "../viewSelection/SelectionControl";
import { useEntryOpen } from "../useEntryOpen";
import { groupValueOf } from "./plannerLayout";
import { usePlannerDragState } from "./PlannerDndContext";
import PlannerDragHandle, { usePlannerDragStart } from "./PlannerDragHandle";
import entryStyles from "../entryActions.module.css";
import styles from "./ViewPlanner.module.css";

/**
 * @file A card of the planner: the record shown through the card display, with a pin marker when a
 * person placed it by hand (pinField), the ⋮ menu of the item actions and the same actions on a
 * right click. A click chooses the card for the record rail. Without an edit form it opens the
 * first item action as a page. A Cmd/Ctrl or middle click opens that action in a new tab. In
 * selection mode the card has its checkbox and a click toggles it (useEntryOpen). A click on a
 * control or a link inside the card is not the card's click (isOwnEntryClick).
 *
 * The whole card is dragged, as in the kanban (PlannerDndContext). A press on the ⋮ menu, the
 * checkbox or a link does not start a drag, and a click without a move stays a click. On touch the
 * card scrolls the page, so it is dragged by its grip on the left, which only a touch screen shows
 * (PlannerDragHandle). The card stays in its place while it is dragged, dimmed, and the drag overlay
 * shows PlannerCardPreview under the pointer. In selection mode and in a view without actions a
 * card does not drag. The card is an entry of its list (`data-planner-entry`), so a drop can
 * measure it. A card is memoized and reads only the drag, not the place under the pointer, so a
 * moving insertion line does not render hundreds of cards again.
 */

/** What every card of a planner shares. */
export interface IPlannerCardSetup {
    entity: IEntity;
    cardDisplay: IDisplay;
    itemActions?: Array<IMenu>;
    editForm?: unknown;
    /** The key of the pin field in the record, when the planner has one. */
    pinKey?: string;
    /** The view hides its actions, e.g. inside a picker. */
    disableActions?: boolean;
    /** The key of the group field in the record, when the planner groups its cards. */
    groupKey?: string;
}

type Props = {
    record: IValues;
    setup: IPlannerCardSetup;
};

function PlannerCard({ record, setup }: Props): ReactElement {
    const t = useT();
    const { entity, cardDisplay, itemActions, editForm, pinKey, disableActions } = setup;
    const hid = getHid(record._hid);
    const { selection, isSelected, onClick, onAuxClick, onMouseDown } = useEntryOpen(hid, { editForm, itemActions, openWithoutForm: true });
    const hasActions = !disableActions && !!itemActions && itemActions.length > 0;
    const pinned = !!pinKey && record[pinKey] === true;
    const dnd = usePlannerDragState();
    const dragData: PlannerDragData = { type: "card", hids: [hid], groupKey: setup.groupKey ? groupValueOf(record[setup.groupKey]) : undefined };
    const canDrag = dnd.enabled && !disableActions && !selection.active;
    const cardRef = useRef<HTMLDivElement>(null);
    const dragStart = usePlannerDragStart();
    const dragging = !!dnd.dragged?.has(hid);

    return <EntryContextMenu actions={itemActions} item={record} disabled={disableActions}>
        <div className={entryStyles.contents}>
            <div
                ref={cardRef}
                className={styles.card}
                data-card-hid={hid}
                data-planner-entry=""
                data-entry-hids={hid}
                data-selected={isSelected ? "" : undefined}
                data-pinned={pinned ? "" : undefined}
                data-dragging={dragging ? "" : undefined}
                data-draggable={canDrag ? "" : undefined}
                onPointerDown={dragStart.onPointerDown}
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
                {canDrag && <PlannerDragHandle id={`card:${hid}`} data={dragData} nodeRef={cardRef} startRef={dragStart.startRef} className={styles.handle} />}
                {selection.active && <span className={styles.cardSelect}>
                    <SelectionControl
                        checked={isSelected}
                        single={selection.single}
                        disabled={!isSelected && selection.limitReached}
                        onChange={() => selection.toggle(hid)}
                    />
                </span>}
                <div
                    className={styles.cardContent}
                    data-handle={canDrag ? "" : undefined}
                    data-actions={hasActions ? "" : undefined}
                    data-selection={selection.active ? "" : undefined}
                >
                    <Display
                        schema={entity.fields}
                        values={record}
                        layouts={cardDisplay.layouts}
                        defaultLabelPlacement={cardDisplay.defaultLabelPlacement}
                    />
                </div>
                {hasActions && <span className={styles.cardActions}>
                    <ViewKanbanItemActions actions={itemActions} item={record} size="small" />
                </span>}
                {pinned && <Tooltip title={t("Placed by hand")}>
                    <span className={styles.pin} data-pin="">
                        <Icon name="push_pin" size="sm" />
                    </span>
                </Tooltip>}
            </div>
        </div>
    </EntryContextMenu>;
}

export default memo(PlannerCard);

/** The card under the pointer while it is dragged: the display of the first card, and the number of cards of a dragged group. */
export function PlannerCardPreview({ records, setup }: { records: ReadonlyArray<IValues>; setup: Pick<IPlannerCardSetup, "entity" | "cardDisplay"> }): ReactElement | null {
    const first = records[0];
    if (!first) return null;
    return <div className={styles.card} data-drag-preview="">
        <div className={styles.cardContent}>
            <Display
                schema={setup.entity.fields}
                values={first}
                layouts={setup.cardDisplay.layouts}
                defaultLabelPlacement={setup.cardDisplay.defaultLabelPlacement}
            />
        </div>
        {records.length > 1 && <span className={styles.previewCount} data-drag-count="">{records.length}</span>}
    </div>;
}
