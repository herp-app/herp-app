import type { IValues } from "herp-types";
import { useState } from "react";
import { Box, Tooltip, Typography } from "@mui/material";
import InsertDriveFileOutlinedIcon from "@mui/icons-material/InsertDriveFileOutlined";
import useConfiguration from "../../utils/useConfiguration";
import { getHid } from "../../utils/helper";
import { assetPreviewUrl, extensionOf, fileTypeColor } from "./assetUtils";

export interface AssetThumbProps {
    /** Asset hid string or a populated asset record. */
    asset: string | IValues;
    /** Edge length of the square thumb (px). */
    size?: number;
    showFilename?: boolean;
    onClick?: () => void;
}

/**
 * Preview thumbnail of an Asset: the preview image when the endpoint serves
 * one (stored thumbnail, or the original for image assets), a file-type icon
 * until then. The file-type flag on the top-right corner shows the extension,
 * color-coded by type family — so every tile is identifiable even without a
 * rendered preview.
 */
function AssetThumb({ asset, size = 80, showFilename = true, onClick }: AssetThumbProps) {
    const hid = getHid(asset);
    const [previewFailed, setPreviewFailed] = useState(false);

    // Populated records already carry the filename; bare hids need a lookup.
    const populated = typeof asset === "object" ? asset : undefined;
    const { data: fetched } = useConfiguration<IValues>(
        !populated && hid ? `/content/system/assets/${hid}` : undefined,
        { staleTime: 1000 * 60 * 5 },
    );
    const record = populated ?? fetched;
    const filename = String(record?.filename ?? "");
    const extension = extensionOf(filename);

    const thumb = previewFailed || !hid
        ? <InsertDriveFileOutlinedIcon sx={{ fontSize: size * 0.6, color: "text.secondary" }} />
        : <img
            src={assetPreviewUrl(hid)}
            alt={filename}
            style={{ width: size, height: size, objectFit: "contain" }}
            onError={() => setPreviewFailed(true)}
        />;

    return (
        <Tooltip title={filename}>
            <Box
                onClick={onClick}
                sx={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    width: size + 16,
                    cursor: onClick ? "pointer" : "default",
                    gap: 0.5,
                }}
            >
                <Box sx={{ position: "relative", width: size, height: size }}>
                    <Box sx={{
                        width: size,
                        height: size,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        border: "1px solid",
                        borderColor: "divider",
                        borderRadius: 1,
                        overflow: "hidden",
                        backgroundColor: "background.default",
                    }}>
                        {thumb}
                    </Box>
                    {extension && (
                        // File-type flag: overlaps the tile border top-right,
                        // color-coded by type family.
                        <Box sx={{
                            position: "absolute",
                            top: -7,
                            right: -7,
                            px: 0.5,
                            py: "1px",
                            borderRadius: "4px",
                            backgroundColor: fileTypeColor(extension),
                            color: "#fff",
                            fontSize: Math.max(8, Math.min(11, size * 0.13)),
                            fontWeight: 700,
                            letterSpacing: "0.03em",
                            textTransform: "uppercase",
                            lineHeight: 1.4,
                            boxShadow: 1,
                            pointerEvents: "none",
                        }}>
                            {extension}
                        </Box>
                    )}
                </Box>
                {showFilename && (
                    <Typography variant="caption" noWrap sx={{ maxWidth: size + 16 }}>
                        {filename}
                    </Typography>
                )}
            </Box>
        </Tooltip>
    );
}

export default AssetThumb;
