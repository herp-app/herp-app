import type { IWorkflowTaskPresentation } from "./workflowTask.js";
import { workflowTaskPresentation } from "./workflowTask.js";

/**
 * @file File intake of a workflow user task (Capture photo, Scan document) and the `camera` and
 * `documentScanner` presentation hints. The intake is a property of the TASK: it says which files
 * an assignee may upload to it and how many, and the server checks uploads and the submit against
 * it alone. The presentation only tells a client how to capture (camera, gallery, downscaling, the
 * document scanner); it never changes validation, and a client that does not know it shows the
 * generic file picker.
 * Dependency-free on purpose: `herp-types/mobile` re-exports it (see `mobile.test.ts`).
 */

/** Hard ceiling of one uploaded task file, whatever a node configures. */
export const WORKFLOW_TASK_FILE_MAX_BYTES = 50 * 1024 * 1024;

/** Hard ceiling of the number of files one task takes, whatever a node configures. */
export const WORKFLOW_TASK_FILE_MAX_COUNT = 50;

/** Which files a task takes (`IWorkflowTaskWire.fileIntake`). */
export interface IWorkflowTaskFileIntake {
    /** Files the standard submit button requires; 0 makes the files optional. */
    minFiles: number;
    /** Most files the task takes; always at least 1. */
    maxFiles: number;
    /** Largest accepted file in bytes. */
    maxBytes: number;
    /** Accepted content types, exact (`image/png`) or by family (`image/*`); empty = any type. */
    contentTypes: string[];
}

function integerIn(raw: unknown, min: number, max: number): number | undefined {
    if (typeof raw !== 'number' || !Number.isInteger(raw)) return undefined;
    return Math.min(Math.max(raw, min), max);
}

/** A content type without parameters, lower-cased (`Image/JPEG; q=1` → `image/jpeg`). */
function bareContentType(raw: string): string {
    return raw.split(';')[0].trim().toLowerCase();
}

const CONTENT_TYPE_PATTERN = /^[a-z0-9.+-]+\/(?:\*|[a-z0-9.+-]+)$/;

/**
 * The file intake of a stored task, read tolerantly: undefined (the task takes no files) unless
 * `raw` is an object with an integer `maxFiles` of at least 1, so a stored `{}` is no intake.
 * `maxFiles` and `maxBytes` are capped at {@link WORKFLOW_TASK_FILE_MAX_COUNT} and
 * {@link WORKFLOW_TASK_FILE_MAX_BYTES} (an absent or unusable `maxBytes` is the ceiling),
 * `minFiles` lies between 0 and `maxFiles` (absent = 0), and unusable content types drop.
 */
export function workflowTaskFileIntake(raw: unknown): IWorkflowTaskFileIntake | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const value = raw as Record<string, unknown>;
    const maxFiles = typeof value.maxFiles === 'number' && Number.isInteger(value.maxFiles) && value.maxFiles >= 1
        ? Math.min(value.maxFiles, WORKFLOW_TASK_FILE_MAX_COUNT)
        : undefined;
    if (maxFiles === undefined) return undefined;
    const contentTypes = Array.isArray(value.contentTypes)
        ? [...new Set(value.contentTypes
            .filter((type): type is string => typeof type === 'string')
            .map(bareContentType)
            .filter((type) => CONTENT_TYPE_PATTERN.test(type)))]
        : [];
    return {
        minFiles: integerIn(value.minFiles, 0, maxFiles) ?? 0,
        maxFiles,
        maxBytes: integerIn(value.maxBytes, 1, WORKFLOW_TASK_FILE_MAX_BYTES) ?? WORKFLOW_TASK_FILE_MAX_BYTES,
        contentTypes,
    };
}

/** Whether an intake accepts a content type: any type when the intake lists none, else an exact
 *  match or a family wildcard (`image/*`). Parameters and case are ignored. */
export function workflowTaskFileIntakeAccepts(intake: IWorkflowTaskFileIntake, contentType: string | undefined): boolean {
    if (intake.contentTypes.length === 0) return true;
    if (!contentType) return false;
    const type = bareContentType(contentType);
    return intake.contentTypes.some((accepted) => accepted === type
        || (accepted.endsWith('/*') && type.startsWith(accepted.slice(0, -1))));
}

/** Renderer name of the camera presentation (`IWorkflowTaskPresentation.renderer`). */
export const WORKFLOW_TASK_CAMERA_RENDERER = 'camera';

/** Default longest image edge in pixels a client scales a photo down to before uploading. */
export const WORKFLOW_TASK_CAMERA_DEFAULT_MAX_LONG_EDGE = 2560;
/** Smallest and largest accepted `maxLongEdge`. */
export const WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE = 640;
export const WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE = 8192;

/** Capture hints of a camera presentation (`IWorkflowTaskPresentation.options`). */
export interface IWorkflowTaskCameraOptions extends Record<string, unknown> {
    /** Whether the client offers picking existing photos besides taking new ones. */
    allowGallery: boolean;
    /** Longest image edge in pixels the client scales photos down to before uploading. */
    maxLongEdge: number;
}

/** A task's presentation hint read as a camera (see {@link workflowTaskCameraPresentation}). */
export interface IWorkflowTaskCameraPresentation extends IWorkflowTaskPresentation {
    renderer: typeof WORKFLOW_TASK_CAMERA_RENDERER;
    options: IWorkflowTaskCameraOptions;
}

/**
 * The camera presentation of a stored task, read tolerantly: undefined unless the presentation
 * names the `camera` renderer. `allowGallery` is on only when stored as `true`; an absent or
 * unusable `maxLongEdge` is the default, a usable one is kept within the accepted range.
 */
export function workflowTaskCameraPresentation(raw: unknown): IWorkflowTaskCameraPresentation | undefined {
    const presentation = workflowTaskPresentation(raw);
    if (!presentation || presentation.renderer !== WORKFLOW_TASK_CAMERA_RENDERER) return undefined;
    const options = presentation.options ?? {};
    return {
        renderer: WORKFLOW_TASK_CAMERA_RENDERER,
        options: {
            allowGallery: options.allowGallery === true,
            maxLongEdge: integerIn(options.maxLongEdge, WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE, WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE)
                ?? WORKFLOW_TASK_CAMERA_DEFAULT_MAX_LONG_EDGE,
        },
    };
}

/** Renderer name of the document scanner presentation (`IWorkflowTaskPresentation.renderer`):
 *  the client scans paper pages (edge detection, perspective correction) into one PDF. */
export const WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER = 'documentScanner';

/** A task's presentation hint read as a document scanner (no options). */
export interface IWorkflowTaskDocumentScannerPresentation extends IWorkflowTaskPresentation {
    renderer: typeof WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER;
}

/** The document scanner presentation of a stored task; undefined unless it names that renderer. */
export function workflowTaskDocumentScannerPresentation(raw: unknown): IWorkflowTaskDocumentScannerPresentation | undefined {
    const presentation = workflowTaskPresentation(raw);
    if (!presentation || presentation.renderer !== WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER) return undefined;
    return { renderer: WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER };
}
