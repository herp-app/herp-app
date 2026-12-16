import type { IWorkflowTaskScannerPresentation, WorkflowCodeFormat } from "herp-core";
import type { WORKFLOW_TASK_SUBMIT_KEY } from "herp-types";
import type { MobileTaskButton } from "herp-core/mobile";
import { MOBILE_TASK_BUTTONS_MAX, WORKFLOW_CODE_FORMATS, isWorkflowCodeFormat, toMobileTaskButton, workflowScanPatternMatches } from "herp-core/mobile";
import { HttpError, OfflineError } from "../session/sessionClient";

/**
 * @file The phone's scanner renderer of a code scan task (presentation `scanner`), as pure
 * functions: the barcode types the camera looks for (the task's formats, none = every format),
 * whether a read code is taken or skipped (format and full-match pattern — scanner hints only, the
 * workflow checks the content; the iOS-stripped UPC-A / EAN-13 zero is normalised), the body of the
 * normal task submit, the custom buttons' submit body, and the inline error text of a failed
 * submit. Used by `ScannerOverlay`. Also the renderer-neutral task buttons every native view
 * draws (`taskCustomButtons`: they complete the task without values, like the page's dismiss
 * buttons; `taskSubmitButton`: the standard submit as a view that draws it shows it), used by
 * `useRun` for the scanner, the camera and the document scanner.
 */

/** The standard submit button of every form task (`WORKFLOW_TASK_SUBMIT_KEY`, a value of the root barrel). */
export const SCANNER_SUBMIT_BUTTON: typeof WORKFLOW_TASK_SUBMIT_KEY = "submit";

/** The camera's barcode types: the task's formats, or every format when it names none. */
export function scannerBarcodeTypes(presentation: IWorkflowTaskScannerPresentation): WorkflowCodeFormat[] {
    const formats = presentation.options.formats ?? [];
    return formats.length > 0 ? [...formats] : [...WORKFLOW_CODE_FORMATS];
}

/** A code the camera read: its text and the reported barcode type. */
export interface IReadCode {
    data: string;
    type: string;
}

/** A code the scanner takes: the text for the task's field and its format, when known. */
export interface ITakenCode {
    code: string;
    format?: WorkflowCodeFormat;
}

export type ScannedCodeVerdict =
    | { kind: "take"; taken: ITakenCode }
    | { kind: "skip"; reason: "empty" | "format" | "pattern" };

/**
 * The format of a read code under the task's formats. iOS has no UPC-A reader: expo-camera maps
 * `upc_a` to the EAN-13 reader and strips the leading zero of every EAN-13 that starts with one,
 * keeping the type `ean13`. A 12-digit `ean13` is therefore always such a stripped code (Android
 * never reports one): it is a UPC-A when the task asks for UPC-A or names no formats (as Android
 * reports it), and the full EAN-13 with its zero restored when the task asks only for EAN-13.
 */
function readFormat(read: IReadCode, formats: ReadonlyArray<WorkflowCodeFormat>): { format: WorkflowCodeFormat | undefined; data: string } | undefined {
    if (read.type === "ean13" && /^\d{12}$/.test(read.data)) {
        if (formats.length === 0 || formats.includes("upc_a")) return { format: "upc_a", data: read.data };
        if (formats.includes("ean13")) return { format: "ean13", data: `0${read.data}` };
        return undefined;
    }
    const format = isWorkflowCodeFormat(read.type) ? read.type : undefined;
    if (formats.length === 0) return { format, data: read.data };
    if (format !== undefined && formats.includes(format)) return { format, data: read.data };
    return undefined;
}

/**
 * Whether the scanner takes a read code: a code of another format than the task asks for, or one
 * that does not match the pattern in full, is skipped and scanning goes on (several codes may be in
 * view). An empty code is skipped, it could never fill the required field.
 */
export function scannedCodeVerdict(presentation: IWorkflowTaskScannerPresentation, read: IReadCode): ScannedCodeVerdict {
    if (read.data.length === 0) return { kind: "skip", reason: "empty" };
    const formatted = readFormat(read, presentation.options.formats ?? []);
    if (!formatted) return { kind: "skip", reason: "format" };
    if (!workflowScanPatternMatches(presentation.options.pattern, formatted.data)) return { kind: "skip", reason: "pattern" };
    return { kind: "take", taken: { code: formatted.data, ...(formatted.format ? { format: formatted.format } : {}) } };
}

/** Body of `POST /workflows/tasks/:id/submit`: the code (and its format) as form values, standard submit. */
export interface IScannerSubmitBody {
    values: Record<string, string>;
    button: typeof WORKFLOW_TASK_SUBMIT_KEY;
}

/** The task's form values from a taken code: `field` gets the code, `formatField` (when set) the known format. */
export function scannerSubmitBody(presentation: IWorkflowTaskScannerPresentation, taken: ITakenCode): IScannerSubmitBody {
    const values: Record<string, string> = { [presentation.field]: taken.code };
    const formatField = presentation.options.formatField;
    if (formatField && formatField !== presentation.field && taken.format) values[formatField] = taken.format;
    return { values, button: SCANNER_SUBMIT_BUTTON };
}

/**
 * The task's custom buttons for a native view, as the shell draws them: every configured button but
 * the standard submit (the view's own action: a scanned code, the uploaded photos, the uploaded
 * scan) that completes the task without values (`submit: false`; the Scan code, Capture photo and
 * Scan document nodes make every custom button one). The label falls back to the key like the
 * page's; buttons the bar contract cannot carry are left out, at most `MOBILE_TASK_BUTTONS_MAX`.
 * `raw` is the task's `buttons` as the server sent it.
 */
export function taskCustomButtons(raw: unknown): MobileTaskButton[] {
    if (!Array.isArray(raw)) return [];
    const buttons: MobileTaskButton[] = [];
    for (const entry of raw as unknown[]) {
        if (buttons.length >= MOBILE_TASK_BUTTONS_MAX) break;
        if (!entry || typeof entry !== "object") continue;
        const { key, label, submit, color, icon } = entry as Record<string, unknown>;
        if (typeof key !== "string" || key === SCANNER_SUBMIT_BUTTON || submit !== false) continue;
        if (buttons.some((existing) => existing.key === key)) continue;
        const button = toMobileTaskButton({
            key,
            label: typeof label === "string" && label.trim().length > 0 ? label : key,
            ...(typeof color === "string" ? { color } : {}),
            ...(typeof icon === "string" ? { icon } : {}),
        });
        if (button) buttons.push(button);
    }
    return buttons;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Label of the standard submit button when the task names none. */
const TASK_SUBMIT_LABEL = "Submit";

/**
 * The task's standard submit button for a native view that draws it (the camera's and the document
 * scanner's hand-over), as the main action: its configured label (falling back to "Submit" like
 * the page's), colour and icon. `raw` is the task's `buttons` as the server sent it; without a
 * usable entry the plain "Submit".
 */
export function taskSubmitButton(raw: unknown): MobileTaskButton {
    const entry = Array.isArray(raw)
        ? (raw as unknown[]).filter(isRecord).find((candidate) => candidate.key === SCANNER_SUBMIT_BUTTON)
        : undefined;
    const label = typeof entry?.label === "string" && entry.label.trim().length > 0 ? entry.label : TASK_SUBMIT_LABEL;
    return toMobileTaskButton({
        key: SCANNER_SUBMIT_BUTTON,
        label,
        primary: true,
        ...(typeof entry?.color === "string" ? { color: entry.color } : {}),
        ...(typeof entry?.icon === "string" ? { icon: entry.icon } : {}),
    }) ?? { key: SCANNER_SUBMIT_BUTTON, label: TASK_SUBMIT_LABEL, primary: true };
}

/** Body of `POST /workflows/tasks/:id/submit` for a custom button: no values, that button. */
export interface IScannerButtonBody {
    values: Record<string, never>;
    button: string;
}

/** The submit body of a custom button: it completes the task without a code. */
export function scannerButtonBody(key: string): IScannerButtonBody {
    return { values: {}, button: key };
}

/** Inline text of a failed submit: the server's message, or what went wrong on the way. */
export function scannerSubmitErrorText(error: unknown): string {
    if (error instanceof OfflineError) return "Server not reachable";
    if (error instanceof HttpError) return error.message;
    return "The code could not be sent";
}
