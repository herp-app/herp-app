import type { IUser, IValues, VersionAction } from "herp-types";
import type { ReactNode } from "react";
import { Avatar, Box, Typography } from "@mui/material";
import EditOutlined from "@mui/icons-material/EditOutlined";
import AddCircleOutline from "@mui/icons-material/AddCircleOutline";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import useConfiguration from "../../utils/useConfiguration";
import { isHidOrTempId } from "../../utils/helper";
import ToggleableDate from "../dates/ToggleableDate";
import UserAvatar from "../user/UserAvatar";
import rowStyles from "./TimelineRows.module.css";

/**
 * @file Small parts that the timeline rows share. These are the relative time, the action icon and
 * verb, the rail marker and the avatar and name of a user.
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

export function actionIcon(action: VersionAction) {
    const sx = { fontSize: 18 };
    if (action === "create") return <AddCircleOutline color="success" sx={sx} />;
    if (action === "delete") return <DeleteOutline color="error" sx={sx} />;
    return <EditOutlined color="action" sx={sx} />;
}

/** Verb for a version action — an English translation key (rendered via <T>). */
export function actionVerb(action: VersionAction): string {
    if (action === "create") return "created";
    if (action === "delete") return "deleted";
    return "changed";
}

/** Fixed-width rail gutter holding a marker centred on the line. The connector
 *  line is drawn per-row (bridging the inter-row gap) rather than as one
 *  continuous element, so non-line rows (e.g. a collapsed zigzag) leave a real
 *  gap instead of relying on a colour mask. */
export function RailMarker({ children }: { children: ReactNode }) {
    return (
        <Box sx={{ width: 32, flexShrink: 0, alignSelf: "stretch", position: "relative", display: "flex", justifyContent: "center", alignItems: "flex-start" }}>
            {/* Spans the full row height (marker + card) and extends 6px past each
                end to meet the neighbouring rows' segments across the Stack's 12px
                spacing. */}
            <Box sx={{ position: "absolute", top: "-6px", bottom: "-6px", left: "50%", transform: "translateX(-50%)", width: "2px", bgcolor: "divider", zIndex: 0 }} />
            <Box sx={{ position: "relative", zIndex: 1, display: "flex" }}>
                {children}
            </Box>
        </Box>
    );
}

/** User avatar by hid (react-query caches; entries by the same author share the fetch). */
export function UserAvatarById({ hid, size }: { hid: string; size: number }) {
    const { data: user } = useConfiguration<IValues>(isHidOrTempId(hid) ? `/content/system/users/${hid}` : undefined);
    const initial = ((user?.realName as string) || (user?.username as string) || hid || "?").charAt(0).toUpperCase();
    return user?.realName
        ? <UserAvatar user={user as unknown as IUser} sx={{ width: size, height: size, fontSize: size / 2 }} />
        : <Avatar sx={{ width: size, height: size, fontSize: size / 2 }}>{initial}</Avatar>;
}

/** User display name by hid. */
export function UserNameById({ hid }: { hid: string }) {
    const { data: user } = useConfiguration<IValues>(isHidOrTempId(hid) ? `/content/system/users/${hid}` : undefined);
    const name = (user?.realName as string) || (user?.username as string) || hid;
    // Inline and in the surrounding size, so a row reads "Name did this · when" on one line.
    return <span className={rowStyles.strong}>{name}</span>;
}
