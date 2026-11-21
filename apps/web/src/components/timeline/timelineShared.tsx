import type { IValues, VersionAction } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";
import { isHidOrTempId } from "../../utils/helper";
import ToggleableDate from "../dates/ToggleableDate";
import rowStyles from "./TimelineRows.module.css";

/**
 * @file Small parts that the timeline rows share: the relative time, the icon name and verb of a
 * version action, and the name of a user.
 */

/** Relative timestamp ("5 minutes ago") with the exact date/time on hover — the
 *  same ToggleableDate the date display widget renders, so phrasing and hover
 *  detail are identical. A click switches to the exact form; the choice is
 *  remembered per `storageKey` (the timeline's hid), so it only changes here. */
export function RelativeTime({ ts, storageKey }: { ts: string; storageKey?: string }) {
    if (!ts) return null;
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return null;
    return <ToggleableDate date={date} storageKey={storageKey} defaultMode="relative" />;
}

/** Material Icons name of a version action, for the activity entries. */
export function actionIconName(action: VersionAction): string {
    if (action === "create") return "add_circle_outline";
    if (action === "delete") return "delete_outline";
    return "edit";
}

/** Verb for a version action — an English translation key (rendered via <T>). */
export function actionVerb(action: VersionAction): string {
    if (action === "create") return "created";
    if (action === "delete") return "deleted";
    return "changed";
}

/** User display name by hid. */
export function UserNameById({ hid }: { hid: string }) {
    const { data: user } = useConfiguration<IValues>(isHidOrTempId(hid) ? `/content/system/users/${hid}` : undefined);
    const name = (user?.realName as string) || (user?.username as string) || hid;
    // Inline and in the surrounding size, so a row reads "Name did this · when" on one line.
    return <span className={rowStyles.strong}>{name}</span>;
}
