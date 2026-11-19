import type { IValues } from "herp-types";
import { Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress } from "herp-ui";
import { useRef, useState } from "react";
import {
    Box,
    Button,
    Chip,
    Divider,
    IconButton,
    Tooltip,
    Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import T, { useT } from "../translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import DisplayLoader from "../displays/DisplayLoader";
import AssetThumb from "./AssetThumb";
import AssetViewer from "./AssetViewer";
import UsageList from "../usages/UsageList";
import {
    ASSET_DETAIL_DISPLAY_HID, assetBlobUrl, deleteAsset, extensionOf, fileTypeColor, replaceAssetFile,
} from "./assetUtils";

export interface AssetDetailSidebarProps {
    /** Asset hid — the sidebar loads the record itself (stays fresh). */
    assetHid: string;
    onClose: () => void;
    /** Called after the asset was deleted (owner refreshes its list). */
    onDeleted?: () => void;
    /** Called after bytes were replaced (owner refreshes its list). */
    onChanged?: () => void;
}

/**
 * Detail sidebar of the asset browser: big preview with viewer
 * click-through, download/replace/delete actions, the meta fields rendered
 * through the overridable `assetDetail` system Display, and the generic
 * "used in" list (GET /usages/:hid) linking every referencing record.
 */
function AssetDetailSidebar({ assetHid, onClose, onDeleted, onChanged }: AssetDetailSidebarProps) {
    const t = useT();
    const replaceInputRef = useRef<HTMLInputElement>(null);
    const [replaceProgress, setReplaceProgress] = useState<number | undefined>(undefined);
    const [actionError, setActionError] = useState<string | undefined>(undefined);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [viewerOpen, setViewerOpen] = useState(false);

    const { data: asset, refetch } = useConfiguration<IValues>(`/content/system/assets/${assetHid}`, { staleTime: 0 });
    // Fetched again by UsageList (react-query dedupes by the shared key); kept
    // here only for the delete-warning count.
    const { data: usages } = useConfiguration<{ data: unknown[]; length: number }>(`/usages/${assetHid}`, { staleTime: 1000 * 30 });

    const filename = String(asset?.filename ?? "");
    const extension = extensionOf(filename);
    const blob = asset?.blob as { size?: number; mimeType?: string } | undefined;

    const usageCount = usages?.data?.length ?? 0;

    const download = () => {
        const anchor = window.document.createElement("a");
        anchor.href = assetBlobUrl(assetHid);
        anchor.download = filename || "file";
        window.document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    };

    const replace = async (file: File) => {
        setActionError(undefined);
        setReplaceProgress(0);
        try {
            await replaceAssetFile({ hid: assetHid, file, onProgress: setReplaceProgress });
            await refetch();
            onChanged?.();
        } catch (failure: any) {
            setActionError(failure?.response?.data?.message ?? failure?.message ?? "Replace failed");
        } finally {
            setReplaceProgress(undefined);
        }
    };

    const remove = async () => {
        setActionError(undefined);
        try {
            await deleteAsset(assetHid);
            setConfirmDelete(false);
            onDeleted?.();
            onClose();
        } catch (failure: any) {
            setConfirmDelete(false);
            setActionError(failure?.response?.data?.message ?? failure?.message ?? "Delete failed");
        }
    };

    return (
        // Frame (width, resize, scrolling) comes from the hosting sidebar —
        // SidebarRight in the admin section.
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Typography variant="subtitle1" noWrap sx={{ flex: 1 }} title={filename}>{filename}</Typography>
                <IconButton size="small" onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
            </Box>

            <Box sx={{ display: "flex", justifyContent: "center" }}>
                <AssetThumb asset={asset ?? assetHid} size={180} showFilename={false} onClick={() => setViewerOpen(true)} />
            </Box>

            <Box sx={{ display: "flex", gap: 0.5, alignItems: "center", flexWrap: "wrap" }}>
                {extension && <Chip size="small" label={extension.toUpperCase()} sx={{ backgroundColor: fileTypeColor(extension), color: "#fff", fontWeight: 600 }} />}
                {blob?.size !== undefined && <Chip size="small" variant="outlined" label={`${Math.ceil((blob.size ?? 0) / 1024)} kB`} />}
                {blob?.mimeType && <Chip size="small" variant="outlined" label={blob.mimeType} />}
                <Box sx={{ flex: 1 }} />
                <Tooltip title={t("Download")}>
                    <IconButton size="small" onClick={download}><DownloadOutlinedIcon fontSize="small" /></IconButton>
                </Tooltip>
                <Tooltip title={t("Replace file")}>
                    <IconButton size="small" onClick={() => replaceInputRef.current?.click()}><SwapHorizIcon fontSize="small" /></IconButton>
                </Tooltip>
                <Tooltip title={usageCount > 0
                    ? t("Remove all usages before this asset can be deleted")
                    : t("Delete asset")}>
                    {/* span wrapper so the tooltip still shows on the disabled button */}
                    <span>
                        <IconButton size="small" color="error" disabled={usageCount > 0} onClick={() => setConfirmDelete(true)}>
                            <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                    </span>
                </Tooltip>
            </Box>

            {replaceProgress !== undefined && <LinearProgress variant="determinate" value={replaceProgress} />}
            {actionError && <Typography variant="caption" color="error">{t(actionError)}</Typography>}

            <Divider />

            {/* Meta fields — rendered through the overridable system Display. */}
            {asset && <DisplayLoader displayId={ASSET_DETAIL_DISPLAY_HID} values={asset} />}

            <Divider />

            <Typography variant="subtitle2"><T>Used in</T></Typography>
            <UsageList contentHid={assetHid} />

            <input
                ref={replaceInputRef}
                type="file"
                hidden
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void replace(file);
                    event.target.value = "";
                }}
            />

            <Dialog role="alertdialog" open={confirmDelete} onClose={() => setConfirmDelete(false)}>
                <DialogTitle><T>Delete asset</T></DialogTitle>
                <DialogContent>
                    <Typography variant="body2">
                        {t("Delete")} „{filename}"?
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmDelete(false)}><T>Cancel</T></Button>
                    <Button color="error" variant="contained" onClick={() => { void remove(); }}><T>Delete</T></Button>
                </DialogActions>
            </Dialog>

            {viewerOpen && (
                <AssetViewer asset={asset ?? assetHid} open={viewerOpen} onClose={() => setViewerOpen(false)} />
            )}
        </Box>
    );
}

export default AssetDetailSidebar;
