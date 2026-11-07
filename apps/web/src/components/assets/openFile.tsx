import type { ViewedFile } from "herp-widget/contract";
import { useCallback, useEffect, useState } from "react";
import { atom, useAtomValue, useSetAtom } from "jotai";
import FileViewer, { type FileViewerKind } from "./FileViewer";
import { viewerKindForMime } from "./assetUtils";

/**
 * @file `useOpenFile`, the host's implementation of the widget runtime's file viewer: a widget hands
 * over a file it loaded (a mail attachment from its app), and {@link FileViewerHost} at the app
 * root shows it in the FileViewer modal — when the browser can draw its type; any other file is
 * downloaded at once. Nothing it hands out runs as herp: a text is shown as plain text (an html
 * file shows its source), an svg is drawn from a data: URL, and the bytes behind the download are
 * typed as a plain file.
 */

/** A file handed to the viewer, with its id in the open list and its resolved type. */
interface IOpenedFile {
    id: number;
    blob: Blob;
    filename: string;
    contentType: string;
}

/**
 * Types some mailers and uploads send as `application/octet-stream`, by file extension — only
 * types the viewer draws without running anything.
 */
const TYPE_BY_EXTENSION: Record<string, string> = {
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
    txt: "text/plain",
    log: "text/plain",
    csv: "text/csv",
    json: "application/json",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
};

/** Picture types every current browser draws (TIFF and HEIC are Safari-only, so they download). */
const DRAWN_IMAGES = new Set([
    "image/png", "image/jpeg", "image/jpg", "image/pjpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml",
    "image/bmp", "image/x-icon", "image/vnd.microsoft.icon",
]);

/** The file's media type without parameters; the extension's for an unnamed or generic one. */
export function resolveType(file: ViewedFile): string {
    const declared = (file.contentType || file.blob.type || "").trim();
    const base = declared.split(";")[0].trim().toLowerCase();
    if (base && base !== "application/octet-stream") return declared;
    const extension = file.filename.split(".").pop()?.toLowerCase() ?? "";
    return TYPE_BY_EXTENSION[extension] ?? (declared || "application/octet-stream");
}

/** The viewer kind for a type, when this browser can draw it. */
export function drawableKind(type: string): FileViewerKind | undefined {
    const base = type.split(";")[0].trim().toLowerCase();
    const kind = viewerKindForMime(base);
    if (kind === "image") return DRAWN_IMAGES.has(base) ? kind : undefined;
    if (kind === "pdf") return navigator.pdfViewerEnabled === false ? undefined : kind;
    if (kind === "video" || kind === "audio") {
        return window.document.createElement(kind).canPlayType(base) !== "" ? kind : undefined;
    }
    return kind;
}

/**
 * A copy of the bytes typed as a plain file. A blob: URL carries herp's origin: one typed html or
 * svg would run as herp if someone opened it in a tab, one typed as a plain file only downloads.
 */
function inertBlob(blob: Blob): Blob {
    return new Blob([blob], { type: "application/octet-stream" });
}

/** Saves a file through a download link. */
function saveFile(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(inertBlob(blob));
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = filename || "file";
    window.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A picture as a data: URL — a document of its own origin, should it be opened in a tab. */
function dataUrlOf(blob: Blob, type: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Not readable")));
        reader.onerror = () => reject(reader.error ?? new Error("Not readable"));
        reader.readAsDataURL(new Blob([blob], { type }));
    });
}

/** The files currently open in the viewer (newest last); rendered once by {@link FileViewerHost}. */
const openFilesAtom = atom<IOpenedFile[]>([]);
const lastFileIdAtom = atom(0);

const pushFileAtom = atom(null, (get, set, file: Omit<IOpenedFile, "id">) => {
    const id = get(lastFileIdAtom) + 1;
    set(lastFileIdAtom, id);
    set(openFilesAtom, [...get(openFilesAtom), { ...file, id }]);
});

const closeFileAtom = atom(null, (get, set, id: number) => {
    set(openFilesAtom, get(openFilesAtom).filter((entry) => entry.id !== id));
});

/**
 * Shows a file in the viewer modal, or downloads it when the browser cannot draw its type. The
 * host's implementation of the `herp-widget` runtime's `useOpenFile`.
 */
export function useOpenFile(): (file: ViewedFile) => void {
    const push = useSetAtom(pushFileAtom);
    return useCallback((file: ViewedFile) => {
        const contentType = resolveType(file);
        if (!drawableKind(contentType)) {
            saveFile(file.blob, file.filename);
            return;
        }
        push({ blob: file.blob, filename: file.filename, contentType });
    }, [push]);
}

/** One open file: its blob URLs live as long as its modal. */
function OpenedFile({ file, onClose }: { file: IOpenedFile; onClose: () => void }) {
    const kind = drawableKind(file.contentType);
    const [urls, setUrls] = useState<{ view: string; download: string } | null>(null);

    useEffect(() => {
        let cancelled = false;
        const created: string[] = [];
        const urlOf = (blob: Blob) => {
            const url = URL.createObjectURL(blob);
            created.push(url);
            return url;
        };
        const download = urlOf(inertBlob(file.blob));
        const base = file.contentType.split(";")[0].trim().toLowerCase();
        if (base === "image/svg+xml") {
            void dataUrlOf(file.blob, base)
                .catch(() => "")
                .then((view) => { if (!cancelled) setUrls({ view, download }); });
        } else if (kind === "text") {
            // FileViewer reads the bytes and shows them as text; the inert copy serves both.
            setUrls({ view: download, download });
        } else {
            setUrls({ view: urlOf(file.blob.type === file.contentType ? file.blob : new Blob([file.blob], { type: file.contentType })), download });
        }
        return () => {
            cancelled = true;
            created.forEach((url) => URL.revokeObjectURL(url));
        };
    }, [file, kind]);

    if (!urls) return null;
    return (
        <FileViewer
            open
            onClose={onClose}
            src={urls.view}
            downloadSrc={urls.download}
            filename={file.filename}
            kind={kind}
            contentType={file.contentType}
            size={file.blob.size}
        />
    );
}

/** Renders the files opened with `useOpenFile`; mounted once at the app root next to the modal root. */
export function FileViewerHost() {
    const files = useAtomValue(openFilesAtom);
    const close = useSetAtom(closeFileAtom);
    return (
        <>
            {files.map((file) => <OpenedFile key={file.id} file={file} onClose={() => close(file.id)} />)}
        </>
    );
}
