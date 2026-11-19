import type { IValues } from "herp-types";
import { Text } from "herp-ui";
import { useMemo } from "react";
import { useAtomValue } from "jotai";
import { Box, IconButton, Tooltip } from "@mui/material";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import HistoryIcon from "@mui/icons-material/History";
import T from "../translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import { getHid } from "../../utils/helper";
import { displayStateAtom } from "../displays/DisplayContext";
import { assetVersionBlobUrl } from "../assets/assetUtils";
import u from "../../ui/layout/utils.module.css";

interface IVersionRow extends IValues {
    _hid: string;
    parent: string;
    action: "create" | "update" | "delete";
    createdAt: string;
    createdBy?: { realName?: string; username?: string } | string;
}

/** Best-effort author label from a populated user record (or a bare hid). */
function authorName(createdBy: IVersionRow["createdBy"]): string {
    if (!createdBy || typeof createdBy === "string") return "";
    return createdBy.realName || createdBy.username || "";
}

/**
 * `versions` layout element: version history of the record the surrounding
 * Display is rendering (hid from the display data context). Entity-agnostic.
 * When the record carries a `blob` (assets), each version row offers a download
 * of that version's file bytes.
 */
export default function LayoutVersions({ title }: { title?: string }) {
    const { values } = useAtomValue(displayStateAtom);
    const record = values as IValues;
    const hid = getHid(record);
    const hasBlob = !!record?.blob;

    const path = useMemo(() => {
        if (!hid) return undefined;
        const filter = encodeURIComponent(JSON.stringify({ fields: { parent: { $eq: hid } } }));
        return `/versions?filter=${filter}`;
    }, [hid]);

    const { data } = useConfiguration<{ data: IVersionRow[]; length: number }>(path, { staleTime: 1000 * 30 });
    const rows = data?.data ?? [];

    if (!hid) return null;

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
            <Text variant="subtitle2">{title || <T>Versions</T>}</Text>
            {rows.length === 0 && (
                <Text variant="caption" color="muted"><T>No versions yet</T></Text>
            )}
            {rows.map((version) => {
                const author = authorName(version.createdBy);
                const when = version.createdAt ? new Date(version.createdAt).toLocaleString() : "";
                const canDownload = hasBlob && version.action !== "delete";
                return (
                    <Box key={getHid(version)} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                        <HistoryIcon fontSize="small" sx={{ color: "text.secondary" }} />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Text className={u.block} variant="caption" noWrap>
                                {when}{author ? ` · ${author}` : ""}
                            </Text>
                            <Text variant="caption" color="muted">{version.action}</Text>
                        </Box>
                        {canDownload && (
                            <Tooltip title={<T>Download this version</T>}>
                                <IconButton
                                    size="small"
                                    component="a"
                                    href={assetVersionBlobUrl(hid, getHid(version))}
                                    download
                                >
                                    <DownloadOutlinedIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )}
                    </Box>
                );
            })}
        </Box>
    );
}
