import type { MouseEvent } from "react";
import { Text, Tooltip, type TextVariant } from "herp-ui";
import { format as formatDate } from "date-fns";
import { useDateDisplayMode, type DateDisplayMode } from "../../utils/dateDisplayMode";
import { relativeParts, absoluteTimestamp } from "../../utils/relativeTime";
import { useDateTimeFormat } from "../../utils/dateFormats";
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
 */
export default function ToggleableDate(props: Props) {
    const { date, storageKey, defaultMode = "absolute", format, variant = "inherit", prefix, suffix } = props;
    const t = useT();
    const dateTimeFormat = useDateTimeFormat();
    const { mode, toggle } = useDateDisplayMode(storageKey, defaultMode);

    const parts = relativeParts(date);
    const relative = t(parts.template, { "$count": parts.count });
    let absolute: string;
    // An invalid format token throws in date-fns — fall back to ISO.
    try { absolute = formatDate(date, format || dateTimeFormat); }
    catch { absolute = date.toISOString(); }

    const shown = mode === "relative" ? relative : absolute;
    const other = mode === "relative" ? absoluteTimestamp(date, dateTimeFormat) : relative;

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
