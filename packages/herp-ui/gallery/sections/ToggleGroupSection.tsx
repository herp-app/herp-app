import * as React from "react";
import { ToggleGroup, type ToggleGroupOption } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui ToggleGroup: text segments, text with icons, icons only,
 * small, disabled, segments with tooltips, and a controlled tile that prints the chosen value. The
 * calendar's mode switch is the first user.
 */

type CalendarMode = "month" | "week" | "workWeek" | "day" | "agenda";

const MODES: ReadonlyArray<ToggleGroupOption<CalendarMode>> = [
    { value: "month", label: "Month", icon: "calendar_view_month" },
    { value: "week", label: "Week", icon: "calendar_view_week" },
    { value: "workWeek", label: "Work week", icon: "view_week" },
    { value: "day", label: "Day", icon: "calendar_view_day" },
    { value: "agenda", label: "Agenda", icon: "view_agenda" },
];

const TEXT_MODES: ReadonlyArray<ToggleGroupOption<CalendarMode>> = MODES.map(({ value, label }) => ({ value, label }));

type Layout = "list" | "grid" | "board";

const LAYOUTS: ReadonlyArray<ToggleGroupOption<Layout>> = [
    { value: "list", label: "List", icon: "view_list" },
    { value: "grid", label: "Grid", icon: "grid_view" },
    { value: "board", label: "Board", icon: "view_kanban" },
];

const TOOLTIP_MODES: ReadonlyArray<ToggleGroupOption<CalendarMode>> = [
    { value: "month", label: "Month", tooltip: "All days of the month in a grid" },
    { value: "week", label: "Week", tooltip: "Seven days with their hours" },
    { value: "day", label: "Day", tooltip: "One day with its hours" },
];

/** One tile with its own state, so every example can be clicked. */
function ModeTile(props: { name: string; options: ReadonlyArray<ToggleGroupOption<CalendarMode>>; size?: "medium" | "small"; disabled?: boolean }) {
    const [mode, setMode] = React.useState<CalendarMode>("week");
    return (
        <Tile name={props.name}>
            <ToggleGroup
                options={props.options}
                value={mode}
                onValueChange={setMode}
                size={props.size}
                disabled={props.disabled}
                aria-label="Calendar view"
            />
        </Tile>
    );
}

function IconOnlyTile(props: { name: string; size?: "medium" | "small" }) {
    const [layout, setLayout] = React.useState<Layout>("list");
    return (
        <Tile name={props.name}>
            <ToggleGroup options={LAYOUTS} value={layout} onValueChange={setLayout} iconOnly size={props.size} aria-label="Layout" />
        </Tile>
    );
}

function ControlledTile() {
    const [mode, setMode] = React.useState<CalendarMode>("month");
    return (
        <Tile name="Controlled" note={`Value: ${mode}`}>
            <ToggleGroup options={TEXT_MODES} value={mode} onValueChange={setMode} size="small" aria-label="Calendar view" />
        </Tile>
    );
}

export function ToggleGroupSection() {
    return (
        <TileGroup title="States">
            <TileGrid>
                <ModeTile name="Text" options={TEXT_MODES} />
                <ModeTile name="Text with icons" options={MODES} />
                <IconOnlyTile name="Icons only (label as name and tooltip)" />
                <ModeTile name="small" options={TEXT_MODES} size="small" />
                <IconOnlyTile name="Icons only, small" size="small" />
                <ModeTile name="disabled" options={MODES} disabled />
                <ModeTile name="With tooltips (label stays the name)" options={TOOLTIP_MODES} />
                <ControlledTile />
            </TileGrid>
        </TileGroup>
    );
}
