import { Avatar, Chip } from "@mui/material";
import ExtensionIcon from "@mui/icons-material/Extension";
import { assetPreviewUrl } from "../../../../components/assets/assetUtils";

/**
 * @file The cells of the apps list that are no fields of the app: its icon and the chip of a
 * waiting update. The table and the card list show the same cells in two sizes.
 */

/**
 * The icon of an app, or a placeholder. The icon is always shown through an <img> (the src of
 * the avatar) and never inline. An svg icon comes from the app, and in an image its scripts
 * cannot run.
 */
export function AppIcon({ icon, label, size, placeholderSize }: {
    icon?: unknown;
    label?: unknown;
    /** Width and height in px. */
    size: number;
    placeholderSize: "inherit" | "small";
}) {
    return (
        <Avatar src={icon ? assetPreviewUrl(String(icon)) : undefined} alt={String(label ?? "")} variant="rounded" sx={{ width: size, height: size }}>
            <ExtensionIcon fontSize={placeholderSize} />
        </Avatar>
    );
}

/** The version of a waiting update as a chip. Nothing when no update waits. */
export function AppUpdateChip({ version }: { version?: string }) {
    return version ? <Chip size="small" color="warning" label={version} /> : null;
}
