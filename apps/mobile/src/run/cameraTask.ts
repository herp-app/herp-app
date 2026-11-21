import type { IWorkflowTaskFileWire } from "herp-types";
import type { IWorkflowTaskFileIntake } from "herp-types/mobile";
import { HttpError, OfflineError } from "../session/sessionClient";

/**
 * @file The phone's renderers of the file tasks — Capture photo (presentation `camera`) and Scan
 * document (presentation `documentScanner`) — as pure functions: the task's routes (the task with
 * its files, upload, one file, submit), the files of a loaded task, how far a photo is scaled down
 * (long edge at most `maxLongEdge`), the upload names of a photo and a scan, the multipart body (a
 * byte-source part, the shape Expo's fetch sends; a photo's JPEG file or a scan's PDF in memory),
 * which local files the phone may delete (its own temp copies, the scanner's page images inside
 * the app's sandbox), how many photos may still be added, when the standard submit may be pressed,
 * the submit body, a refused file removal that means the file is gone already, the caption texts
 * (page count, file size) and the inline error texts. Used by `CameraOverlay` and
 * `DocumentScanOverlay`.
 */

/** Content type of every photo the phone uploads: it converts each one to JPEG. */
export const PHOTO_CONTENT_TYPE = "image/jpeg";

/** Content type of every scan the phone uploads: its pages become one PDF. */
export const SCAN_CONTENT_TYPE = "application/pdf";

/** `GET`: the task with its uploaded files. */
export function taskPath(taskHid: string): string {
    return `/workflows/tasks/${encodeURIComponent(taskHid)}`;
}

/** `POST` (multipart, one part `file`): uploads a file to the task. */
export function taskFilesPath(taskHid: string): string {
    return `${taskPath(taskHid)}/files`;
}

/** `GET` (the bytes, inline) or `DELETE` one uploaded file of the task. */
export function taskFilePath(taskHid: string, fileId: string): string {
    return `${taskFilesPath(taskHid)}/${encodeURIComponent(fileId)}`;
}

/** `POST`: completes the task with a button. */
export function taskSubmitPath(taskHid: string): string {
    return `${taskPath(taskHid)}/submit`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

/** The uploaded files of a loaded task (`GET /workflows/tasks/:id`), oldest first; entries without a file id are left out. */
export function taskFilesOf(task: unknown): IWorkflowTaskFileWire[] {
    if (!isRecord(task) || !Array.isArray(task.files)) return [];
    return (task.files as unknown[]).filter((file): file is IWorkflowTaskFileWire =>
        isRecord(file) && typeof file.file === "string" && file.file.length > 0);
}

/**
 * The resize of a photo whose long edge exceeds `maxLongEdge`: the long side set to it, the other
 * follows the aspect ratio. Undefined when the photo fits or its size is unknown (0).
 */
export function photoResize(width: number, height: number, maxLongEdge: number): { width: number } | { height: number } | undefined {
    if (!(width > 0) || !(height > 0) || Math.max(width, height) <= maxLongEdge) return undefined;
    return width >= height ? { width: maxLongEdge } : { height: maxLongEdge };
}

const UNSAFE_NAME_CHARS = /[\u0000-\u001F\u007F/\\:"]/g;

function twoDigits(value: number): string {
    return String(value).padStart(2, "0");
}

/** `YYYYMMDD-HHMMSS` of `at` in local time. */
function localStamp(at: Date): string {
    const day = `${at.getFullYear()}${twoDigits(at.getMonth() + 1)}${twoDigits(at.getDate())}`;
    const time = `${twoDigits(at.getHours())}${twoDigits(at.getMinutes())}${twoDigits(at.getSeconds())}`;
    return `${day}-${time}`;
}

/**
 * The upload name of a photo: the picked file's name with a `.jpg` extension (it is uploaded as
 * JPEG), else `photo-YYYYMMDD-HHMMSS.jpg` of `at` in local time.
 */
export function photoFileName(original: string | null | undefined, at: Date): string {
    const base = (original ?? "").replace(UNSAFE_NAME_CHARS, "").replace(/\.[^.]*$/, "").trim();
    if (base.length > 0) return `${base}.jpg`;
    return `photo-${localStamp(at)}.jpg`;
}

/** The upload name of a scan: `scan-YYYYMMDD-HHMMSS.pdf` of `at` (when it was scanned) in local time. */
export function scanFileName(at: Date): string {
    return `scan-${localStamp(at)}.pdf`;
}

/** Something that hands out a file's bytes, e.g. expo-file-system's `File`. */
export interface IByteSource {
    bytes(): Promise<Uint8Array>;
}

/**
 * A file part as Expo's `fetch` (the global fetch since SDK 52) sends it: it reads `bytes()` when
 * the request goes out, with `name` as the filename and `type` as the part's content type. React
 * Native's `{ uri, name, type }` parts are refused by it ("Unsupported FormDataPart"), so a local
 * file is handed over as its byte source instead.
 */
export interface IUploadFilePart extends IByteSource {
    name: string;
    type: string;
}

/** The `file` part of an upload: `source`'s bytes, read when the request goes out, under `name` as `type`. */
export function uploadFilePart(source: IByteSource, name: string, type: string): IUploadFilePart {
    return { name, type, bytes: () => source.bytes() };
}

/** The multipart body of a task file upload: the one part `file`. */
export function uploadFileForm(part: IUploadFilePart): FormData {
    const form = new FormData();
    // Expo's FormData keeps a non-Blob object as it is; the DOM typings only know Blob and string.
    (form as unknown as { append(field: string, part: IUploadFilePart): void }).append("file", part);
    return form;
}

/** The `file` part of a photo upload: the JPEG's bytes under the photo's upload name. */
export function photoUploadPart(source: IByteSource, name: string): IUploadFilePart {
    return uploadFilePart(source, name, PHOTO_CONTENT_TYPE);
}

/** The multipart body of a photo upload: one part `file` (see {@link photoUploadPart}). */
export function photoUploadForm(source: IByteSource, name: string): FormData {
    return uploadFileForm(photoUploadPart(source, name));
}

/** The `file` part of a scan upload: the PDF built in memory (nothing is written to disk) under the scan's upload name. */
export function scanUploadPart(pdf: Uint8Array, name: string): IUploadFilePart {
    return uploadFilePart({ bytes: async () => pdf }, name, SCAN_CONTENT_TYPE);
}

/** The multipart body of a scan upload: one part `file` (see {@link scanUploadPart}). */
export function scanUploadForm(pdf: Uint8Array, name: string): FormData {
    return uploadFileForm(scanUploadPart(pdf, name));
}

/** `file:///private/var/…` and `file:///var/…` name the same iOS file. */
function withoutPrivatePrefix(uri: string): string {
    return uri.replace(/^file:\/\/\/private\//, "file:///");
}

/**
 * Whether `uri` is a local file inside the app's cache directory (`cacheUri`, expo-file-system's
 * `Paths.cache.uri`): the picker's copies and the JPEGs this phone made live there, and only those
 * are deleted after an upload.
 */
export function isCacheFile(uri: string | undefined, cacheUri: string): boolean {
    if (!uri || !uri.startsWith("file://") || !cacheUri.startsWith("file://")) return false;
    const directory = withoutPrivatePrefix(cacheUri.endsWith("/") ? cacheUri : `${cacheUri}/`);
    const file = withoutPrivatePrefix(uri);
    return file.startsWith(directory) && file.length > directory.length && !file.includes("/../");
}

/**
 * Whether `uri` is a local file inside one of the app's own directories (`directoryUris`, e.g.
 * expo-file-system's `Paths.cache.uri` and `Paths.document.uri`): the document scanner writes its
 * page images there (Documents on iOS, the cache on Android), and only those are deleted after a
 * scan.
 */
export function isSandboxFile(uri: string | undefined, directoryUris: ReadonlyArray<string>): boolean {
    return directoryUris.some((directoryUri) => isCacheFile(uri, directoryUri));
}

/** How many photos may still be added: the intake's maximum minus every photo in the strip (uploaded, under way or failed). */
export function photosRemaining(intake: IWorkflowTaskFileIntake, inStrip: number): number {
    return Math.max(0, intake.maxFiles - inStrip);
}

/** The standard submit hands the photos over: no upload under way and at least `minFiles` uploaded. */
export function cameraCanSubmit(intake: IWorkflowTaskFileIntake, uploaded: number, uploading: boolean): boolean {
    return !uploading && uploaded >= intake.minFiles;
}

/** Body of `POST /workflows/tasks/:id/submit`: no values (the photos are the task's files), the pressed button. */
export interface ICameraSubmitBody {
    values: Record<string, never>;
    button: string;
}

/** The submit body of the standard button (hands the photos over) or a custom one (completes without them). */
export function cameraSubmitBody(button: string): ICameraSubmitBody {
    return { values: {}, button };
}

/** A refused `DELETE` of a task file that means it is gone already (removed elsewhere): the server's 404. */
export function isFileGone(error: unknown): boolean {
    return error instanceof HttpError && error.status === 404;
}

/** The page count of a scan: "1 page", "3 pages". */
export function pageCountText(pages: number): string {
    return pages === 1 ? "1 page" : `${pages} pages`;
}

const KILOBYTE = 1024;
const MEGABYTE = 1024 * KILOBYTE;

/** A file size in the caption: bytes, whole KB, MB with one decimal below 10 MB (the server counts 1 MB as 1024 × 1024 bytes). */
export function fileSizeText(bytes: number): string {
    if (!(bytes >= 0)) return "";
    if (bytes < KILOBYTE) return `${Math.round(bytes)} B`;
    if (bytes < MEGABYTE) return `${Math.min(1023, Math.round(bytes / KILOBYTE))} KB`;
    const megabytes = bytes / MEGABYTE;
    return megabytes < 10 ? `${megabytes.toFixed(1)} MB` : `${Math.round(megabytes)} MB`;
}

/** Inline text of a failed request: the server's message (a refused upload says why), offline, or `fallback`. */
export function cameraErrorText(error: unknown, fallback: string): string {
    if (error instanceof OfflineError) return "Server not reachable";
    if (error instanceof HttpError) return error.message;
    return fallback;
}
