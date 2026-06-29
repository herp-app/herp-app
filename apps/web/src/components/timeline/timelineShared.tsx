import type { IField, IUser, IValues, VersionAction } from "herp-types";
import type { ReactNode } from "react";
import { Avatar, Box, Typography } from "@mui/material";
import EditOutlined from "@mui/icons-material/EditOutlined";
import AddCircleOutline from "@mui/icons-material/AddCircleOutline";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import useConfiguration from "../../utils/useConfiguration";
import { isValidHid } from "../../utils/helper";
import { relativeParts } from "../../utils/relativeTime";
import { useT } from "../translation/Translation";
import UserAvatar from "../user/UserAvatar";

/** Field types whose display widget renders a value richer than plain text
 *  (tags/chips, resolved references, booleans, dates) — worth routing through
 *  FieldDisplay. Plain string/number stay as text. */
export const RICH_FIELD_TYPES = new Set(["enumeration", "multiple", "reference", "referenceMultiple", "boolean", "date", "keyValue"]);

/** Resolves a field path to its definition (from the target entity schema). */
export type FieldOf = (path: string) => IField | undefined;

/** Relative timestamp ("5 minutes ago"), translated via the same template layer
 *  as the FieldDateRelative display widget so the phrasing localizes. */
export function RelativeTime({ ts }: { ts: string }) {
    const t = useT();
    if (!ts) return null;
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return null;
    const parts = relativeParts(date);
    return <>{t(parts.template, { "$count": parts.count })}</>;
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

/** Fixed-width rail gutter holding a marker centred on the line. The marker's
 *  paper background masks the line behind it. */
export function RailMarker({ children }: { children: ReactNode }) {
    return (
        <Box sx={{ width: 32, flexShrink: 0, display: "flex", justifyContent: "center" }}>
            <Box sx={{ bgcolor: "background.paper", borderRadius: "50%", display: "flex", p: 0.25 }}>
                {children}
            </Box>
        </Box>
    );
}

/** User avatar by hid (react-query caches; entries by the same author share the fetch). */
export function UserAvatarById({ hid, size }: { hid: string; size: number }) {
    const { data: user } = useConfiguration<IValues>(isValidHid(hid) ? `/content/system/users/${hid}` : undefined);
    const initial = ((user?.realName as string) || (user?.username as string) || hid || "?").charAt(0).toUpperCase();
    return user?.realName
        ? <UserAvatar user={user as unknown as IUser} sx={{ width: size, height: size, fontSize: size / 2 }} />
        : <Avatar sx={{ width: size, height: size, fontSize: size / 2 }}>{initial}</Avatar>;
}

/** User display name by hid. */
export function UserNameById({ hid }: { hid: string }) {
    const { data: user } = useConfiguration<IValues>(isValidHid(hid) ? `/content/system/users/${hid}` : undefined);
    const name = (user?.realName as string) || (user?.username as string) || hid;
    return <Typography variant="body2" sx={{ fontWeight: 500 }}>{name}</Typography>;
}
