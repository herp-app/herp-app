import type { IField } from 'herp-types';

/** The bundle every designer-synthetic field carries (schemas built client-
 *  side for pill publishing and hardcoded forms — never persisted). */
export const WORKFLOW_DESIGNER_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/**
 * A synthetic `IField` literal for the designer's client-built schemas
 * (context publishing, hardcoded editor forms, condition value editors).
 * `_hid` must be STABLE per call site — form field atoms key on it.
 * Fields default to optional; `extra` merges over everything (labels,
 * `items`, `fields`, `idType`, …).
 */
export function syntheticField(hid: string, name: string, fieldType: string, label: string, extra: Record<string, unknown> = {}): IField {
    return {
        _hid: hid,
        type: 'field',
        bundle: WORKFLOW_DESIGNER_BUNDLE,
        fieldType,
        name,
        label,
        optional: true,
        ...extra,
    } as IField;
}
