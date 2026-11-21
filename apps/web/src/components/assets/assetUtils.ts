import type { IAssetViewerInternal, IValues } from "herp-types";
import Axios from "axios";
import Config from "../../Config";
import { queryClient } from "../../Initializer";

/**
 * @file Shared helpers of the asset UI: blob, preview and version URLs, tile sizes, file-type
 * badges, upload / replace / delete calls, the readable reason of a failed upload, the
 * internal viewer kind of a mime type and the decoding of a text file the viewer shows.
 */

/** Stream URL of an asset's original bytes (range-capable endpoint). */
export function assetBlobUrl(hid: string): string {
    return `${Config.backend_uri}/assets/${hid}/blob`;
}

/** URL of the cached preview image (404 while none exists — img onError). */
export function assetPreviewUrl(hid: string): string {
    return `${Config.backend_uri}/assets/${hid}/preview`;
}

/** Stream URL of the file bytes as they were at a specific version. */
export function assetVersionBlobUrl(hid: string, versionHid: string): string {
    return `${Config.backend_uri}/assets/${hid}/versions/${versionHid}/blob`;
}

/** Widget-configurable tile size (asset widget `configuration.size`). */
export type AssetTileSize = "s" | "m" | "l" | "xl";

const TILE_SIZES: Record<AssetTileSize, number> = {
    s: 48,
    m: 80,
    l: 120,
    xl: 180,
};

/** Pixel edge length for a tile-size key (default `m`). */
export function tileSizePx(size?: string): number {
    return TILE_SIZES[(size as AssetTileSize) ?? "m"] ?? TILE_SIZES.m;
}

/** Lowercase extension of a filename ("" when none). */
export function extensionOf(filename?: string): string {
    if (!filename || !filename.includes(".")) return "";
    return filename.split(".").pop()?.toLowerCase() ?? "";
}

/** File-type families → badge colors (the extension flag on tiles). */
const TYPE_COLORS: Array<{ color: string; extensions: string[] }> = [
    { color: "#2e7d32", extensions: ["png", "jpg", "jpeg", "gif", "webp", "heic", "bmp", "tiff"] }, // images
    { color: "#c62828", extensions: ["pdf"] },                                                      // pdf
    { color: "#d84315", extensions: ["eps", "ai", "psd", "indd", "svg"] },                          // design/print
    { color: "#6a1b9a", extensions: ["mp4", "webm", "mov", "avi", "mkv"] },                         // video
    { color: "#ef6c00", extensions: ["mp3", "wav", "ogg", "flac", "aac"] },                         // audio
    { color: "#1565c0", extensions: ["doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods"] },  // office
    { color: "#455a64", extensions: ["txt", "md", "csv", "json", "xml", "yml", "yaml", "log"] },    // text/data
    { color: "#795548", extensions: ["zip", "rar", "7z", "tar", "gz"] },                            // archives
    { color: "#00838f", extensions: ["stl", "step", "stp", "obj", "3mf", "dxf", "gpx", "kml"] },    // 3d/geo
];

/** Badge color for an extension; neutral grey for unknown types. */
export function fileTypeColor(extension: string): string {
    const match = TYPE_COLORS.find((family) => family.extensions.includes(extension));
    return match?.color ?? "#616161";
}

export interface IUploadAssetArgs {
    file: File;
    /** AssetType hid the file is uploaded as. */
    assetType: string;
    onProgress?: (percent: number) => void;
}

/**
 * Upload a file as a new Asset. Multipart field order matters: the server
 * consumes the file part as a stream, so `assetType` must be appended BEFORE
 * the file or it would not be readable yet at that point.
 */
export async function uploadAsset({ file, assetType, onProgress }: IUploadAssetArgs): Promise<IValues> {
    const form = new FormData();
    form.append("assetType", assetType);
    form.append("file", file, file.name);

    const response = await Axios.post(`${Config.backend_uri}/assets`, form, {
        onUploadProgress: (event) => {
            if (onProgress && event.total) {
                onProgress(Math.round((event.loaded / event.total) * 100));
            }
        },
    });
    return response.data as IValues;
}

/** The readable reason of a failed upload: the server's message, else the transport error. */
export function uploadErrorMessage(error: unknown): string {
    if (Axios.isAxiosError<{ message?: string; error?: string } | undefined>(error)) {
        return error.response?.data?.message ?? error.response?.data?.error ?? error.message;
    }
    return error instanceof Error ? error.message : "Upload failed";
}

/** Drop the cached record of an asset (e.g. after replace/delete). */
export function invalidateAsset(hid: string) {
    void queryClient.invalidateQueries([`/content/system/assets/${hid}`]);
}

/** Replace the file bytes of an asset (creates a Version server-side). */
export async function replaceAssetFile(args: { hid: string; file: File; onProgress?: (percent: number) => void }): Promise<IValues> {
    const form = new FormData();
    form.append("file", args.file, args.file.name);
    const response = await Axios.put(`${Config.backend_uri}/assets/${args.hid}`, form, {
        onUploadProgress: (event) => {
            if (args.onProgress && event.total) {
                args.onProgress(Math.round((event.loaded / event.total) * 100));
            }
        },
    });
    invalidateAsset(args.hid);
    return response.data as IValues;
}

/** Delete an asset record (blob bytes are collected by the server GC). */
export async function deleteAsset(hid: string): Promise<void> {
    await Axios.delete(`${Config.backend_uri}/assets/${hid}`);
    invalidateAsset(hid);
}

/** Hid of the overridable system display rendering asset meta info. */
export const ASSET_DETAIL_DISPLAY_HID = "Display.6b0000000000000000000130";

/**
 * Infer the internal viewer kind from a mime type — the fallback when the
 * AssetType doesn't pin `viewer.internal.kind` explicitly.
 */
export function viewerKindForMime(mimeType?: string): IAssetViewerInternal["kind"] | undefined {
    if (!mimeType) return undefined;
    if (mimeType.startsWith("image/")) return "image";
    if (mimeType === "application/pdf") return "pdf";
    if (mimeType.startsWith("video/")) return "video";
    if (mimeType.startsWith("audio/")) return "audio";
    if (mimeType.startsWith("text/") || mimeType === "application/json") return "text";
    return undefined;
}

/**
 * Text bytes as a string: in the declared charset, else UTF-8 when they are, else Windows-1252.
 * `partial` is the beginning of a longer file — a character cut at its end is not a reason to
 * give up on UTF-8.
 */
export function decodeText(bytes: Uint8Array, type: string, partial = false): string {
    const declared = /charset="?([^";\s]+)"?/i.exec(type)?.[1];
    if (declared) {
        try {
            return new TextDecoder(declared).decode(bytes, { stream: partial });
        } catch {
            // An unknown charset label: guess below.
        }
    }
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: partial });
    } catch {
        return new TextDecoder("windows-1252").decode(bytes);
    }
}
