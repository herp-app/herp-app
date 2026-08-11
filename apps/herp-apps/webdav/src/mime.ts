import { extensionOf } from "./naming.js";

/**
 * WebDAV clients are sloppy about Content-Type on PUT — Finder and the
 * Windows redirector typically send application/octet-stream or nothing.
 * The stored blob mimeType drives thumbnails (`image/*`/`application/pdf`)
 * and viewers, so derive a real type from the filename whenever the client
 * did not provide a usable one.
 */
const MIME_BY_EXTENSION: Record<string, string> = {
    // images
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    bmp: "image/bmp",
    heic: "image/heic",
    svg: "image/svg+xml",
    tif: "image/tiff",
    tiff: "image/tiff",
    // documents
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    csv: "text/csv",
    json: "application/json",
    xml: "application/xml",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    odt: "application/vnd.oasis.opendocument.text",
    ods: "application/vnd.oasis.opendocument.spreadsheet",
    // print / design
    eps: "application/postscript",
    ai: "application/postscript",
    ps: "application/postscript",
    indd: "application/x-indesign",
    // audio / video
    mp3: "audio/mpeg",
    wav: "audio/wav",
    m4a: "audio/mp4",
    mp4: "video/mp4",
    mov: "video/quicktime",
    avi: "video/x-msvideo",
    mkv: "video/x-matroska",
    webm: "video/webm",
    // archives / misc
    zip: "application/zip",
    gz: "application/gzip",
    "7z": "application/x-7z-compressed",
    stl: "model/stl",
    gpx: "application/gpx+xml",
};

/** Types that carry no information — treat like a missing header. */
const GENERIC_TYPES = new Set(["application/octet-stream", "binary/octet-stream", "application/binary"]);

export function mimeTypeFor(filename: string, clientType: string | undefined): string {
    const normalized = clientType?.split(";")[0].trim().toLowerCase();
    if (normalized && !GENERIC_TYPES.has(normalized)) return normalized;
    return MIME_BY_EXTENSION[extensionOf(filename)] ?? "application/octet-stream";
}
