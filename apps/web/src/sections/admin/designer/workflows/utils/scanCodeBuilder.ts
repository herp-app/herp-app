import type { IField, ISchema } from 'herp-types';
import type { ScanCodeData, ScanCodeValue } from 'herp-core';
import { SCAN_CODE_MAX_BYTES, buildScanTriggerCode, isScanTriggerKey } from 'herp-core';
import { getHid } from '../../../../../utils/helper';

/**
 * @file Pure core of the scan trigger's QR code builder: turns the payload values entered in the
 * builder's form into the flat payload of a herp scan code, writes the code text with the shared
 * herp-core `buildScanTriggerCode`, and decides whether the code may be downloaded (saved
 * workflow, valid key, every required value present and encodable, no field errors, at most
 * SCAN_CODE_MAX_BYTES). Also names the download files.
 */

/** What the builder needs to write a code. */
export interface IScanCodeDraftInput {
    /** The saved workflow's hid; undefined while the workflow was never saved. */
    workflowHid: string | undefined;
    /** Whether the designer holds changes that are not saved yet. */
    unsaved: boolean;
    /** The scan trigger's `key` config value. */
    triggerKey: unknown;
    /** Embedded payload schema (empty when the trigger declares no payload). */
    schema: ISchema;
    /** The values entered in the builder's form, by field name. */
    values: Record<string, unknown>;
    /** Number of fields the form currently marks as invalid. */
    fieldErrors: number;
}

/** The code the builder shows, and whether it may be downloaded. */
export interface IScanCodeDraft {
    /** The code text (exactly `buildScanTriggerCode`), undefined when none can be written. */
    text?: string;
    /** UTF-8 size of `text`; 0 without one. */
    bytes: number;
    /** Why the code may not be downloaded (empty when it may). */
    problems: string[];
    /** Whether the PNG/SVG downloads are enabled. */
    downloadable: boolean;
    /** Set when nothing can be built until the workflow is saved. */
    saveFirst: boolean;
}

function isEmptyValue(value: unknown): boolean {
    return value === undefined || value === null || value === ''
        || (Array.isArray(value) && value.length === 0);
}

function fieldLabel(name: string, field: IField): string {
    return typeof field.label === 'string' && field.label ? field.label : name;
}

/** One list entry as text: a string, a date as ISO text, or the hid of a picked record. */
function listItemText(item: unknown): string | undefined {
    if (typeof item === 'string') return item;
    if (item instanceof Date) return Number.isNaN(item.getTime()) ? undefined : item.toISOString();
    if (item && typeof item === 'object') return getHid(item) || undefined;
    return undefined;
}

/** A form value as a flat scan code value, or undefined when a code cannot carry it. */
export function toScanCodeValue(value: unknown): ScanCodeValue | undefined {
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
    if (Array.isArray(value)) {
        const items: string[] = [];
        for (const item of value) {
            const text = listItemText(item);
            if (text === undefined) return undefined;
            items.push(text);
        }
        return items;
    }
    // A picked record (reference widget): its hid.
    if (value && typeof value === 'object') return getHid(value) || undefined;
    return undefined;
}

/**
 * The payload of a code from the form values, in schema order: empty values are left out
 * (a required one is a problem), values of keys outside the schema are ignored, and a value a
 * code cannot carry (e.g. a list of numbers) is a problem.
 */
export function scanCodePayload(schema: ISchema, values: Record<string, unknown>): { data: ScanCodeData; problems: string[] } {
    const entries: Array<[string, ScanCodeValue]> = [];
    const problems: string[] = [];
    for (const [name, field] of Object.entries(schema)) {
        const raw = values[name];
        if (isEmptyValue(raw)) {
            if (!field.optional) problems.push(`"${fieldLabel(name, field)}" is required`);
            continue;
        }
        const value = toScanCodeValue(raw);
        if (value === undefined) {
            problems.push(`"${fieldLabel(name, field)}" cannot be carried in a code`);
            continue;
        }
        entries.push([name, value]);
    }
    return { data: Object.fromEntries(entries), problems };
}

/**
 * The builder's code: nothing until the workflow is saved without pending changes (the code
 * must name the saved workflow and its saved trigger key); otherwise the text written by
 * `buildScanTriggerCode` from the values entered so far, downloadable only when no problem is
 * left. A code over SCAN_CODE_MAX_BYTES gets no text.
 */
export function scanCodeDraft(input: IScanCodeDraftInput): IScanCodeDraft {
    if (!input.workflowHid || input.unsaved) {
        return { bytes: 0, problems: ['Save the workflow first'], downloadable: false, saveFirst: true };
    }
    if (!isScanTriggerKey(input.triggerKey)) {
        return { bytes: 0, problems: ['The scan trigger needs a valid key'], downloadable: false, saveFirst: false };
    }
    const { data, problems } = scanCodePayload(input.schema, input.values);
    if (input.fieldErrors > 0) problems.push('Fix the marked fields');

    let text: string | undefined;
    try {
        text = buildScanTriggerCode({ workflow: input.workflowHid, key: input.triggerKey, data });
    } catch (error) {
        const message = error instanceof Error ? error.message.replace(/^Scan code: /, '') : String(error);
        problems.push(message.charAt(0).toUpperCase() + message.slice(1));
    }
    const bytes = text !== undefined ? new TextEncoder().encode(text).length : 0;
    return {
        ...(text !== undefined ? { text } : {}),
        bytes,
        problems,
        downloadable: text !== undefined && bytes <= SCAN_CODE_MAX_BYTES && problems.length === 0,
        saveFirst: false,
    };
}

/** Download file name `<workflow>-<key>.<extension>`, reduced to file-name-safe characters. */
export function scanCodeFileName(workflowName: unknown, triggerKey: string, extension: 'png' | 'svg'): string {
    const safe = (value: string) => value.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '');
    const workflow = typeof workflowName === 'string' ? safe(workflowName) : '';
    return `${workflow || 'workflow'}-${safe(triggerKey) || 'code'}.${extension}`;
}
