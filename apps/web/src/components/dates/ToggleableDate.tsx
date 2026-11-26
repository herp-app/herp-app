import type { MouseEvent } from "react";
import { Text, Tooltip, type TextVariant } from "herp-ui";
import { useDateDisplayMode, type DateDisplayMode } from "../../utils/dateDisplayMode";
import { relativeParts, absoluteTimestamp, formatTimestamp } from "../../utils/relativeTime";
import { useDateTimeFormat } from "../../utils/dateFormats";
import { useDisplayTimeZone } from "../../utils/displayTimeZone";
import { useT } from "../translation/Translation";
import styles from "./ToggleableDate.module.css";

type Props = {
    date: Date;
    /** Remembers the chosen mode under this key (see useDateDisplayMode); unset = per instance. */
    storageKey?: string;
    /** What shows until the user switches. */
    defaultMode?: DateDisplayMode;
    /** date-fns format of the absolute form; unset = the translated `dateTimeFormat`. */
    format?: string;
    variant?: TextVariant;
    prefix?: string;
    suffix?: string;
};

/**
 * @file A date that shows either its exact timestamp or its relative distance ("5 minutes ago"),
 * with the other form in the tooltip (herp-ui Text and Tooltip). It never wraps, so "19.10.2026
 * 12:54" stays on one line in a table cell (designer, 2026-11-19). A click swaps the two and goes no further — inside a
 * table row the date wins over the row's own click. The choice is remembered per
 * `storageKey`. The relative phrasing goes through the translation layer (`$count` variable).
 * The timestamp shows in the display zone, and a bad format falls back to the default format there.
 */
export default function ToggleableDate(props: Props) {
    const { date, storageKey, defaultMode = "absolute", format, variant = "inherit", prefix, suffix } = props;
    const t = useT();
    const dateTimeFormat = useDateTimeFormat();
    const zone = useDisplayTimeZone();
    const { mode, toggle } = useDateDisplayMode(storageKey, defaultMode);

    const parts = relativeParts(date);
    const relative = t(parts.template, { "$count": parts.count });
    const absolute = formatTimestamp(date, zone, format || dateTimeFormat);

    const shown = mode === "relative" ? relative : absolute;
    const other = mode === "relative" ? absoluteTimestamp(date, zone, dateTimeFormat) : relative;

    const onClick = (event: MouseEvent<HTMLSpanElement>) => {
        event.stopPropagation();
        event.preventDefault();
        toggle();
    };

    return (
        <Tooltip title={other} placement="top">
            <Text
                variant={variant}
                component="span"
                onClick={onClick}
                className={styles.date}
            >
                {prefix}{shown}{suffix}
            </Text>
        </Tooltip>
    );
}
