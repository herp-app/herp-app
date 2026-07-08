import type { IFieldDocument, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from "herp-types";
import { useState } from "react";
import { useAtomValue } from "jotai";
import { Box } from "@mui/material";
import { getHid } from "../../../../utils/helper";
import { displayStateAtom } from "../../../displays/DisplayContext";
import AssetThumb from "../../../assets/AssetThumb";
import AssetViewer from "../../../assets/AssetViewer";
import { assetBlobUrl, assetPreviewUrl, tileSizePx } from "../../../assets/assetUtils";

interface IFieldAssetImageConfiguration extends IValues {
    /** thumb = small preview tile (search rows); full = large original image. */
    variant?: "thumb" | "full";
    /** Tile size (s/m/l/xl) when variant is a thumb. */
    size?: string;
}

type BlobValue = IValues | string | null | undefined;

/**
 * Display widget for an asset's own file bytes, placed on the asset display's
 * `blob` field. The blob handle carries no hid, so the asset record (and thus
 * the preview/blob URL) is read from the surrounding Display context. Click
 * opens the full asset viewer.
 */
function FieldAssetImage(props: IFieldsDisplayWidgetProps<BlobValue, IFieldDocument, IFieldWidget<IFieldAssetImageConfiguration>>) {
    const { widget } = props;
    const { values } = useAtomValue(displayStateAtom);
    const record = values as IValues;
    const hid = getHid(record);
    const [viewerOpen, setViewerOpen] = useState(false);
    const [failed, setFailed] = useState(false);

    if (!hid) return null;

    const variant = widget?.configuration?.variant ?? "thumb";
    const blob = record?.blob as { mimeType?: string } | undefined;
    const isImage = (blob?.mimeType ?? "").startsWith("image/");

    if (variant === "thumb") {
        return <>
            <AssetThumb asset={record} size={tileSizePx(widget?.configuration?.size)} showFilename={false} onClick={() => setViewerOpen(true)} />
            {viewerOpen && <AssetViewer asset={record} open={viewerOpen} onClose={() => setViewerOpen(false)} />}
        </>;
    }

    // full: the large original for images, the preview (icon fallback) otherwise.
    const src = isImage ? assetBlobUrl(hid) : assetPreviewUrl(hid);
    return <>
        <Box
            onClick={() => setViewerOpen(true)}
            sx={{ display: "flex", justifyContent: "center", cursor: "pointer", width: "100%" }}
        >
            {failed
                ? <AssetThumb asset={record} size={240} showFilename={false} />
                : <img
                    src={src}
                    alt=""
                    style={{ maxWidth: "100%", maxHeight: "70vh", objectFit: "contain" }}
                    onError={() => setFailed(true)}
                />}
        </Box>
        {viewerOpen && <AssetViewer asset={record} open={viewerOpen} onClose={() => setViewerOpen(false)} />}
    </>;
}

export default FieldAssetImage;
