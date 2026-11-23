import type { ReactNode } from "react";
import { Text } from "herp-ui";
import { Box } from "@mui/material";

/**
 * @file The dashed square tile next to a row of file previews that starts an action on click
 * (upload, link) and optionally takes files dropped onto it. Shared by the multiple-assets input
 * widget and the file area of a workflow task.
 */

export interface IUploadTileProps {
    /** Edge length in pixels (the previews' tile size). */
    size: number;
    icon: ReactNode;
    label: ReactNode;
    onClick: () => void;
    /** Files dropped onto the tile; without it the tile takes no drops. */
    onDropFiles?: (files: FileList) => void;
    disabled?: boolean;
}

export default function UploadTile({ size, icon, label, onClick, onDropFiles, disabled }: IUploadTileProps) {
    return (
        <Box
            role="button"
            aria-disabled={disabled || undefined}
            onClick={disabled ? undefined : onClick}
            onDragOver={onDropFiles && !disabled ? (event) => event.preventDefault() : undefined}
            onDrop={onDropFiles && !disabled
                ? (event) => {
                    event.preventDefault();
                    if (event.dataTransfer.files?.length) onDropFiles(event.dataTransfer.files);
                }
                : undefined}
            sx={{
                width: size,
                height: size,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                border: "1px dashed",
                borderColor: "divider",
                borderRadius: 1,
                cursor: disabled ? "default" : "pointer",
                color: "text.secondary",
                opacity: disabled ? 0.5 : 1,
                ...(disabled ? {} : { "&:hover": { borderColor: "primary.main", color: "primary.main" } }),
            }}
        >
            {icon}
            <Text variant="caption">{label}</Text>
        </Box>
    );
}
