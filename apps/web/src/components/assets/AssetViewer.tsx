import type { IAssetBlob, IAssetType, IMicroservice, IValues } from "herp-types";
import { useEffect, useMemo, useState } from "react";
import { Box, IconButton, Tooltip, Typography } from "@mui/material";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import { Modal } from "../../app/modal/Modal";
import type { ModalSize } from "../../app/modal/modalStore";
import useConfiguration from "../../utils/useConfiguration";
import useContent from "../../utils/useContent";
import { getHid } from "../../utils/helper";
import { refreshToken } from "../../utils/tokenManager";
import { assetBlobUrl, viewerKindForMime } from "./assetUtils";

export interface AssetViewerProps {
    /** Asset hid string or populated record. */
    asset: string | IValues;
    open: boolean;
    onClose: () => void;
}

/** Frame chrome above the content (path bar + borders) — used to derive the
 *  content-box height from the frame height for aspect-ratio sizing. */
const FRAME_CHROME_PX = 42;
const FRAME_HEIGHT = "88vh";

/** Approximate A4 portrait incl. the browser PDF toolbar — PDFs don't expose
 *  their page size to us, so the frame uses a paper-like default. */
const PDF_ASPECT = 0.74;

function aspectSize(aspect: number): ModalSize {
    return {
        width: `min(calc((${FRAME_HEIGHT} - ${FRAME_CHROME_PX}px) * ${aspect}), 92vw)`,
        height: FRAME_HEIGHT,
    };
}

/**
 * Viewer for one Asset in the global modal. Binding order (per AssetType):
 * 1. `viewer.embedded` — iframe onto the microservice endpoint through the
 *    ingress proxy (`/services/{name}/ui…`), the layoutEmbedded mechanism.
 * 2. `viewer.internal.kind` — shipped element for image/pdf/text/audio/video.
 * 3. Fallback — kind inferred from the blob mime type, else a hint.
 *
 * The content fills the modal body exactly (no body scrollbar — inner
 * viewers like the PDF plugin own the scrolling), the frame width follows
 * the content's aspect ratio, and downloading lives in the path bar.
 */
function AssetViewer({ asset, open, onClose }: AssetViewerProps) {
    const hid = getHid(asset);

    // The blob loads browser-natively (img/video/object/download) via the
    // short-lived x-accessToken cookie — refresh once per open so the cookie
    // window is guaranteed fresh before the content mounts.
    const [tokenReady, setTokenReady] = useState(false);
    useEffect(() => {
        if (!open) {
            setTokenReady(false);
            return;
        }
        void refreshToken().finally(() => setTokenReady(true));
    }, [open]);

    // Measured media aspect (width/height) — drives the frame width.
    const [mediaAspect, setMediaAspect] = useState<number | undefined>(undefined);
    useEffect(() => {
        setMediaAspect(undefined);
    }, [hid]);

    const populated = typeof asset === "object" ? asset : undefined;
    const { data: fetched } = useConfiguration<IValues>(
        open && !populated && hid ? `/content/system/assets/${hid}` : undefined,
    );
    const record = populated ?? fetched;
    const blob = record?.blob as IAssetBlob | undefined;
    const filename = String(record?.filename ?? "");

    const assetTypeHid = record ? getHid(record.assetType) : "";
    const { data: assetType } = useConfiguration<IAssetType>(
        open && assetTypeHid ? `/asset-types/${assetTypeHid}` : undefined,
    );

    // Embedded viewers address the service by NAME in the proxy path; the
    // AssetType stores the microservice hid — resolve via the registry list.
    const embedded = assetType?.viewer?.embedded;
    const { data: microservices } = useContent<IMicroservice>(open && embedded ? "/microservices" : undefined);
    const embeddedSrc = useMemo(() => {
        if (!embedded || !hid) return undefined;
        const service = microservices?.data?.find((m) => getHid(m) === getHid(embedded.microservice));
        if (!service) return undefined;
        return `/services/${service.name}/ui${embedded.viewEndpoint}?asset=${encodeURIComponent(hid)}`;
    }, [embedded, microservices, hid]);

    if (!open || !tokenReady) return null;

    const blobUrl = hid ? assetBlobUrl(hid) : "";
    const kind = assetType?.viewer?.internal?.kind ?? viewerKindForMime(blob?.mimeType);

    // Frame size follows the content: PDFs get a paper-like portrait frame,
    // images/videos their measured aspect; text/embedded a large frame;
    // audio a compact bar.
    let size: ModalSize = "lg";
    if (embeddedSrc || kind === "text") {
        size = "xl";
    } else if (kind === "pdf") {
        size = aspectSize(PDF_ASPECT);
    } else if ((kind === "image" || kind === "video") && mediaAspect) {
        size = aspectSize(mediaAspect);
    } else if (kind === "image" || kind === "video") {
        size = { width: "60vw", height: FRAME_HEIGHT };
    } else if (kind === "audio") {
        size = { width: "min(560px, 92vw)", height: "160px" };
    }

    let content: React.ReactNode;
    if (embeddedSrc) {
        content = <iframe
            src={embeddedSrc}
            title={filename}
            style={{ width: "100%", height: "100%", border: 0 }}
        />;
    } else if (kind === "image") {
        content = <img
            src={blobUrl}
            alt={filename}
            onLoad={(event) => {
                const img = event.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                    setMediaAspect(img.naturalWidth / img.naturalHeight);
                }
            }}
            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
        />;
    } else if (kind === "pdf") {
        content = <object data={blobUrl} type="application/pdf" style={{ width: "100%", height: "100%" }}>
            <Typography sx={{ p: 2 }}>PDF preview is not supported in this browser.</Typography>
        </object>;
    } else if (kind === "video") {
        content = <video
            controls
            src={blobUrl}
            onLoadedMetadata={(event) => {
                const video = event.currentTarget;
                if (video.videoWidth && video.videoHeight) {
                    setMediaAspect(video.videoWidth / video.videoHeight);
                }
            }}
            style={{ maxWidth: "100%", maxHeight: "100%" }}
        />;
    } else if (kind === "audio") {
        content = <audio controls src={blobUrl} style={{ width: "100%", padding: "0 16px" }} />;
    } else if (kind === "text") {
        content = <iframe src={blobUrl} title={filename} style={{ width: "100%", height: "100%", border: 0 }} />;
    } else {
        content = <Typography color="text.secondary" sx={{ p: 3 }}>
            No viewer available for this file type — use the download button in the top bar.
        </Typography>;
    }

    const download = () => {
        if (!blobUrl) return;
        const anchor = window.document.createElement("a");
        anchor.href = blobUrl;
        anchor.download = filename || "file";
        window.document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    };

    const downloadAction = (
        <Tooltip title={`Download ${filename}${blob?.size ? ` (${Math.ceil(blob.size / 1024)} kB)` : ""}`}>
            <span>
                <IconButton size="small" onClick={download} disabled={!blobUrl}>
                    <DownloadOutlinedIcon fontSize="small" />
                </IconButton>
            </span>
        </Tooltip>
    );

    return (
        <Modal open={open} label={filename || "Asset"} size={size} onClose={onClose} showApply={false} actions={downloadAction}>
            {/* Fills the modal body exactly — no body scrollbar; inner viewers
                (PDF plugin, iframes) own their scrolling. */}
            <Box sx={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
            }}>
                {content}
            </Box>
        </Modal>
    );
}

export default AssetViewer;
