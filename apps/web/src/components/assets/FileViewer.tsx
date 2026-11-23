import type { IAssetViewerInternal } from "herp-types";
import { IconButton, Text } from "herp-ui";
import { useEffect, useState } from "react";
import { Box, Tooltip } from "@mui/material";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import { Modal } from "../../app/modal/Modal";
import type { ModalSize } from "../../app/modal/modalStore";
import { decodeText } from "./assetUtils";
import { useT } from "../translation/Translation";
import u from "../../ui/layout/utils.module.css";

/**
 * @file The file viewer in the global modal: one file drawn by the browser's own element for its
 * kind (picture, PDF, video, audio) or by an app's viewer page, sized to the content, with the
 * download in the path bar; a text is read and shown as plain text, so whatever it is — html, an
 * svg source, a CSV the browser would rather download — it runs nothing. Assets open in it
 * (AssetViewer) and so do the files app widgets hand over with `useOpenFile` (openFile.tsx).
 */

export type FileViewerKind = IAssetViewerInternal["kind"];

export interface FileViewerProps {
    open: boolean;
    onClose: () => void;
    /** Where the bytes load from: a herp route (served with the file safety headers) or a blob: URL. */
    src: string;
    /** Where the download button loads from, when not `src` (a text shown re-encoded downloads its original bytes). */
    downloadSrc?: string;
    filename: string;
    /** Path-bar label; the file name by default. */
    label?: string;
    /** How the file is drawn; without one the viewer only offers the download. */
    kind?: FileViewerKind;
    /** The media type a text is decoded by, when `src` does not answer with it (a blob: URL). */
    contentType?: string;
    /** Bytes, for the download tooltip. */
    size?: number;
    /** An app's viewer page, shown instead of the browser's own element. */
    embeddedSrc?: string;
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

/** How much of a text the viewer reads — a log of hundreds of megabytes is downloaded, not drawn. */
const TEXT_LIMIT_BYTES = 2 * 1024 * 1024;

/** The first `limit` bytes of a response, and whether there were more. */
async function readStart(response: Response, limit: number): Promise<{ bytes: Uint8Array; cut: boolean }> {
    const reader = response.body?.getReader();
    if (!reader) {
        const all = new Uint8Array(await response.arrayBuffer());
        return { bytes: all.subarray(0, limit), cut: all.length > limit };
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size <= limit) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
    }
    const cut = size > limit;
    if (cut) await reader.cancel();
    const bytes = new Uint8Array(Math.min(size, limit));
    let offset = 0;
    for (const chunk of chunks) {
        if (offset >= bytes.length) break;
        const part = chunk.subarray(0, bytes.length - offset);
        bytes.set(part, offset);
        offset += part.length;
    }
    return { bytes, cut };
}

/** A text file as plain text: read, decoded and set as text — never parsed as a document. */
function FileText({ src, contentType, onFailed }: { src: string; contentType?: string; onFailed: (failed: boolean) => void }) {
    const [text, setText] = useState<{ value: string; cut: boolean } | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        setText(null);
        void (async () => {
            const response = await fetch(src, { signal: controller.signal });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const { bytes, cut } = await readStart(response, TEXT_LIMIT_BYTES);
            const type = contentType ?? response.headers.get("content-type") ?? "";
            if (!controller.signal.aborted) setText({ value: decodeText(bytes, type, cut), cut });
        })().catch(() => {
            if (!controller.signal.aborted) onFailed(true);
        });
        return () => controller.abort();
    }, [src, contentType, onFailed]);

    if (!text) return null;
    return (
        <Box sx={{ alignSelf: "stretch", flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
            {text.cut ? (
                <Text className={`${u.px2} ${u.pt1}`} variant="caption" color="muted">
                    Only the beginning of the file is shown — download it for the rest.
                </Text>
            ) : null}
            <Box component="pre" sx={{
                m: 0, p: 2, flex: 1, overflow: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word",
                fontFamily: "monospace", fontSize: 13,
            }}>
                {text.value}
            </Box>
        </Box>
    );
}

/**
 * The content fills the modal body exactly (no body scrollbar — inner viewers like the PDF plugin
 * own the scrolling), the frame width follows the content's aspect ratio, and a file the browser
 * fails to draw (a TIFF in Chrome, a codec it lacks, a text that does not load) leaves the
 * download hint instead of a broken element.
 */
function FileViewer({ open, onClose, src, downloadSrc, filename, label, kind, contentType, size: bytes, embeddedSrc }: FileViewerProps) {
    const t = useT();
    // Measured media aspect (width/height) — drives the frame width.
    const [mediaAspect, setMediaAspect] = useState<number | undefined>(undefined);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        setMediaAspect(undefined);
        setFailed(false);
    }, [src]);

    if (!open) return null;

    const shown = failed ? undefined : kind;

    // Frame size follows the content: PDFs get a paper-like portrait frame,
    // images/videos their measured aspect; text/embedded a large frame;
    // audio a compact bar.
    let size: ModalSize = "lg";
    if (embeddedSrc || shown === "text") {
        size = "xl";
    } else if (shown === "pdf") {
        size = aspectSize(PDF_ASPECT);
    } else if ((shown === "image" || shown === "video") && mediaAspect) {
        size = aspectSize(mediaAspect);
    } else if (shown === "image" || shown === "video") {
        size = { width: "60vw", height: FRAME_HEIGHT };
    } else if (shown === "audio") {
        size = { width: "min(560px, 92vw)", height: "160px" };
    }

    let content: React.ReactNode;
    if (embeddedSrc) {
        content = <iframe
            src={embeddedSrc}
            title={filename}
            style={{ width: "100%", height: "100%", border: 0 }}
        />;
    } else if (shown === "image") {
        content = <img
            src={src}
            alt={filename}
            onLoad={(event) => {
                const img = event.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                    setMediaAspect(img.naturalWidth / img.naturalHeight);
                }
            }}
            onError={() => setFailed(true)}
            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
        />;
    } else if (shown === "pdf") {
        content = <object data={src} type="application/pdf" style={{ width: "100%", height: "100%" }}>
            <Text className={u.p2}>PDF preview is not supported in this browser.</Text>
        </object>;
    } else if (shown === "video") {
        content = <video
            controls
            src={src}
            onLoadedMetadata={(event) => {
                const video = event.currentTarget;
                if (video.videoWidth && video.videoHeight) {
                    setMediaAspect(video.videoWidth / video.videoHeight);
                }
            }}
            onError={() => setFailed(true)}
            style={{ maxWidth: "100%", maxHeight: "100%" }}
        />;
    } else if (shown === "audio") {
        content = <audio controls src={src} onError={() => setFailed(true)} style={{ width: "100%", padding: "0 16px" }} />;
    } else if (shown === "text") {
        content = <FileText src={src} contentType={contentType} onFailed={setFailed} />;
    } else {
        content = <Text className={u.p3} color="muted">
            No viewer available for this file type — use the download button in the top bar.
        </Text>;
    }

    const href = downloadSrc ?? src;
    const download = () => {
        if (!href) return;
        const anchor = window.document.createElement("a");
        anchor.href = href;
        anchor.download = filename || "file";
        window.document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    };

    const downloadAction = (
        <Tooltip title={`${t("Download")} ${filename}${bytes ? ` (${Math.ceil(bytes / 1024)} kB)` : ""}`}>
            <span>
                <IconButton size="small" onClick={download} disabled={!href}>
                    <DownloadOutlinedIcon fontSize="small" />
                </IconButton>
            </span>
        </Tooltip>
    );

    return (
        <Modal open={open} label={label ?? (filename || "File")} size={size} onClose={onClose} showApply={false} actions={downloadAction}>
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

export default FileViewer;
