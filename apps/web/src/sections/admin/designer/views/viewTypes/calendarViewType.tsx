import type { IViewTypeDesigner } from "../viewTypeDesigner";
import { getHid } from "../../../../../utils/helper";

/**
 * @file The calendar view type in the view designer. It has the texts of the calendar, the picture
 * of its tile, its action list, its references and the shared switches it hides. The calendar
 * editor is viewSidebar/CalendarSidebar.tsx. Keep this file free of editors and of the save store,
 * see viewTypeDesigner.ts.
 */

function CalendarSchematic() {
    // A header row, then five day columns. Every day has entries at other times.
    const dayXs = [8, 37, 66, 95, 124];
    const entries: Array<Array<[number, number]>> = [[[28, 14]], [[44, 22]], [[24, 10], [52, 18]], [[36, 14]], [[60, 16]]];
    return (
        <>
            <rect x="4" y="4" width="152" height="92" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.25" />
            <rect x="8" y="8" width="144" height="8" rx="2" fill="currentColor" fillOpacity="0.1" />
            {dayXs.map((x, index) => (
                <g key={`day-${x}`}>
                    <rect x={x} y="20" width="28" height="72" rx="2" fill="none" stroke="currentColor" strokeOpacity="0.15" />
                    {entries[index].map(([y, height]) => (
                        <rect key={`entry-${x}-${y}`} x={x + 3} y={y} width="22" height={height} rx="2" fill="currentColor" fillOpacity="0.3" />
                    ))}
                </g>
            ))}
        </>
    );
}

/** Makes a hid of a loaded reference. A hid and an empty value stay as they are. */
function flatten(value: unknown): unknown {
    return value === undefined || value === null || typeof value === "string"
        ? value
        : getHid(value as Parameters<typeof getHid>[0]);
}

/** Makes hids of the loaded fields inside the time block. */
function normalizeTime(time: unknown): unknown {
    const block = time as { range?: Record<string, unknown>; fields?: Record<string, unknown> } | undefined;
    if (!block) return time;
    return {
        ...block,
        ...(block.range ? { range: { ...block.range, field: flatten(block.range.field) } } : {}),
        ...(block.fields ? {
            fields: {
                ...block.fields,
                start: flatten(block.fields.start),
                end: flatten(block.fields.end),
                allDay: flatten(block.fields.allDay),
            },
        } : {}),
    };
}

function normalizeCalendar(raw: unknown): unknown {
    const calendar = raw as Record<string, unknown>;
    const color = calendar.color as Record<string, unknown> | undefined;
    const itemActions = Array.isArray(calendar.itemActions) ? calendar.itemActions.map(flatten) : calendar.itemActions;
    // A key without a value stays undefined. The save drops it, like the kanban does.
    return {
        ...calendar,
        time: normalizeTime(calendar.time),
        display: flatten(calendar.display),
        color: color?.field ? { ...color, field: flatten(color.field) } : color,
        createAction: flatten(calendar.createAction),
        editForm: flatten(calendar.editForm),
        itemActions,
    };
}

export const calendarViewType: IViewTypeDesigner<"calendar"> = {
    label: "Calendar",
    description: "Entries in a month, week, day or agenda, from a date range or date fields. Drag to move, pull the edge to resize.",
    Schematic: CalendarSchematic,
    actionLists: [
        { key: "itemActions", title: "Item actions", subtitle: "Per-entry buttons shown on each calendar entry." },
    ],
    // The calendar sorts by time and shows all entries of its window, so it has no sorting and no pages.
    hiddenSharedSwitches: ["disableSorting", "disablePagination"],
    normalize: normalizeCalendar,
    // The time fields, the colour field, the display, the menus and the edit form. The runtime reads
    // all of them as objects, so the preview swaps them. Without a loaded edit form the calendar shows no rail.
    references: [
        { path: "time.range.field", refType: "field", swapInPreview: true },
        { path: "time.fields.start", refType: "field", swapInPreview: true },
        { path: "time.fields.end", refType: "field", swapInPreview: true },
        { path: "time.fields.allDay", refType: "field", swapInPreview: true },
        { path: "display", refType: "display", swapInPreview: true },
        { path: "color.field", refType: "field", swapInPreview: true },
        { path: "editForm", refType: "form", swapInPreview: true },
        { path: "createAction", refType: "menu", swapInPreview: true },
        { path: "itemActions[]", refType: "menu", swapInPreview: true },
    ],
};
