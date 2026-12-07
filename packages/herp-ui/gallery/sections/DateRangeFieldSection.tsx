import * as React from "react";
import { Avatar, DateRangeField, type DateRangeFieldProps } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui DateRangeField: every tile is a working field with simple demo
 * rules (a new range is one hour or one day long, moving the start keeps the length, all day keeps
 * the days, back to timed it starts at 09:00) and prints the local value it holds. The states: empty,
 * timed, all day, in another zone (the zone chooser shows at once), with seconds, a 15 minute step,
 * an end before the start (error), the error of a form, disabled, changed, small, a presence avatar
 * and German labels. In the app the caller formats the text with herp-times in the display zone and
 * owns the real edit rules (dateRangeEdit.ts), the demo only joins the local strings.
 */

const DISPLAY_ZONE = "Europe/Berlin";
const ZONES = ["America/New_York", "Asia/Tokyo", "Europe/Berlin", "Europe/London", "UTC"];

interface Range {
    start: string | null;
    end: string | null;
    allDay: boolean;
    timeZone: string;
}

/** Minutes since 1970 of a local time or day, read as if it were UTC, so no zone of the browser counts. */
function minutesOf(local: string): number {
    const [day, time = "00:00:00"] = local.split("T");
    const [year, month, date] = day.split("-").map(Number);
    const [hours, minutes, seconds = 0] = time.split(":").map(Number);
    return Date.UTC(year, month - 1, date, hours, minutes, seconds) / 60000;
}

/** The local time (or the day) of minutes since 1970, with its seconds when they are not zero. */
function localOf(minutes: number, allDay: boolean): string {
    const iso = new Date(Math.round(minutes * 60000)).toISOString();
    if (allDay) return iso.slice(0, 10);
    return iso.slice(17, 19) === "00" ? iso.slice(0, 16) : iso.slice(0, 19);
}

/** "24.11.2026, 09:00" or "24.11.2026" from a local string. */
function shown(local: string): string {
    const [day, time] = local.split("T");
    const [year, month, date] = day.split("-");
    return time ? `${date}.${month}.${year}, ${time}` : `${date}.${month}.${year}`;
}

function textOf(range: Range): string {
    if (range.start === null || range.end === null) return "";
    const zone = range.allDay || range.timeZone === DISPLAY_ZONE ? "" : ` (${range.timeZone})`;
    return `${shown(range.start)} – ${shown(range.end)}${zone}`;
}

type DemoProps = Omit<DateRangeFieldProps, "text" | "start" | "end" | "allDay" | "timeZone" | "onStartChange" | "onEndChange" | "onAllDayChange" | "onTimeZoneChange" | "onClear"> & {
    name: string;
    initial: Partial<Range>;
    clearable?: boolean;
};

function Demo({ name, initial, clearable = true, ...rest }: DemoProps) {
    const [range, setRange] = React.useState<Range>({ start: null, end: null, allDay: false, timeZone: DISPLAY_ZONE, ...initial });

    const changeStart = (start: string | null) => setRange((before) => {
        if (start === null) return { ...before, start: null, end: null };
        if (before.start === null || before.end === null) {
            const end = before.allDay ? start : localOf(minutesOf(start) + 60, false);
            return { ...before, start, end };
        }
        const shift = minutesOf(start) - minutesOf(before.start);
        return { ...before, start, end: localOf(minutesOf(before.end) + shift, before.allDay) };
    });

    // Back to timed always gives 09:00 to 10:00, so a timed range never keeps a day as its start.
    const changeAllDay = (allDay: boolean) => setRange((before) => {
        if (before.start === null) return { ...before, allDay };
        const day = before.start.slice(0, 10);
        if (!allDay) return { ...before, allDay, start: `${day}T09:00`, end: `${day}T10:00` };
        return { ...before, allDay, start: day, end: before.end === null ? day : before.end.slice(0, 10) };
    });

    return (
        <Tile name={name} note={`${range.start ?? "null"} → ${range.end ?? "null"}${range.allDay ? ", all day" : `, ${range.timeZone}`}`}>
            <DateRangeField
                label="When"
                locale="de-DE"
                text={textOf(range)}
                start={range.start}
                end={range.end}
                allDay={range.allDay}
                onStartChange={changeStart}
                onEndChange={(end) => setRange((before) => ({ ...before, end }))}
                onAllDayChange={changeAllDay}
                timeZone={range.timeZone}
                timeZoneOptions={ZONES}
                foldTimeZone={range.timeZone === DISPLAY_ZONE}
                onTimeZoneChange={(timeZone) => setRange((before) => ({ ...before, timeZone }))}
                onClear={clearable ? () => setRange((before) => ({ ...before, start: null, end: null })) : undefined}
                {...rest}
            />
        </Tile>
    );
}

const TIMED: Partial<Range> = { start: "2026-11-24T09:00", end: "2026-11-24T10:30" };

export function DateRangeFieldSection() {
    return (
        <>
            <TileGroup title="Values">
                <TileGrid>
                    <Demo name="empty" initial={{}} />
                    <Demo name="timed" initial={TIMED} />
                    <Demo name="all day (end is the last day)" initial={{ start: "2026-11-24", end: "2026-11-26", allDay: true }} />
                    <Demo name="another zone (chooser shows at once)" initial={{ ...TIMED, timeZone: "Asia/Tokyo" }} />
                    <Demo name="with seconds" initial={{ start: "2026-11-24T09:00:15", end: "2026-11-24T09:42:50" }} withSeconds />
                    <Demo name="15 minute step" initial={TIMED} minuteStep={15} />
                </TileGrid>
            </TileGroup>
            <TileGroup title="States">
                <TileGrid>
                    <Demo name="end before start" initial={{ start: "2026-11-24T09:00", end: "2026-11-24T08:00" }} error helperText="The end is before the start" endError endHelperText="The end is before the start" />
                    <Demo name="error of the form" initial={{}} required clearable={false} error helperText="Required" />
                    <Demo name="helper text" initial={TIMED} helperText="Local time of the site" />
                    <Demo name="disabled" initial={TIMED} disabled />
                    <Demo name="changed" initial={TIMED} changed />
                    <Demo name="small" initial={TIMED} size="small" />
                    <Demo name="presence in end adornment" initial={TIMED} endAdornment={<Avatar size="small" color="teal">JH</Avatar>} />
                    <Demo
                        name="German labels"
                        initial={TIMED}
                        label="Zeitraum"
                        labels={{
                            edit: "Zeitraum bearbeiten",
                            start: "Beginn",
                            end: "Ende",
                            allDay: "Ganztägig",
                            timeZone: "Zeitzone",
                            seconds: "Sekunden",
                            clear: "Leeren",
                            close: "Schließen",
                            chooseYear: "Jahr wählen",
                            showOptions: "Optionen zeigen",
                            noTimeZone: "Keine Zeitzone gefunden",
                        }}
                    />
                </TileGrid>
            </TileGroup>
        </>
    );
}
