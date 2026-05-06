/**
 * Resource types saved by DesignerSave, the cross-resource reference graph,
 * and the save order. Co-locating these keeps them consistent: the order must
 * be a valid topological sort of REFERENCES (referenced types saved first).
 *
 * Reference paths are tentative for non-trivial shapes (layout slot assignments,
 * entity field arrays); they are refined per real save flow in later phases.
 * The mechanism — temp-hid allocation + post-save rewriting — is what's stable.
 */

export type ResourceType =
    | 'field'
    | 'form'
    | 'layout'
    | 'display'
    | 'inputWidget'
    | 'displayWidget'
    | 'entity';

export type ChangeOp =
    | { kind: 'create'; tempHid: string; data: unknown }
    | { kind: 'update'; hid: string; data: unknown }
    | { kind: 'delete'; hid: string };

export interface DesignerChange {
    type: ResourceType;
    op: ChangeOp;
}

export interface SaveResult {
    type: ResourceType;
    tempHid?: string;
    hid: string;
}

export interface ReferenceLocation {
    /**
     * Path inside the resource's data. Dot-notation; `[]` enters every array element.
     * Examples: `'layoutHid'`, `'slots[].assignedHid'`, `'fields[]'`.
     * Terminal segment may be a HerpId string or an object with `_hid`; both are rewritten.
     */
    path: string;
    refType: ResourceType;
}

export const REFERENCES: Partial<Record<ResourceType, ReferenceLocation[]>> = {
    field: [
        { path: 'defaultInputWidget', refType: 'inputWidget' },
        { path: 'defaultDisplayWidget', refType: 'displayWidget' },
    ],
    layout: [{ path: 'slots[].assignedHid', refType: 'field' }],
    form: [
        { path: 'layoutHid', refType: 'layout' },
        // Form-level layouts array: each `layout` is the layout doc's hid;
        // each slot's `element` is a field hid (or embedded layout hid). Both
        // can be tempHids for newly-created resources and need rewriting.
        { path: 'layouts[].layout', refType: 'layout' },
        { path: 'layouts[].slots[].element', refType: 'field' },
        // Entity reference (sent as hid string by FormSync).
        { path: 'entity', refType: 'entity' },
    ],
    display: [{ path: 'layoutHid', refType: 'layout' }],
    entity: [{ path: 'fields[]', refType: 'field' }],
};

export const SAVE_ORDER: ResourceType[] = [
    'inputWidget',
    'displayWidget',
    'field',
    'entity',
    'layout',
    'form',
    'display',
];

/**
 * Endpoints used to label requests in dryRun logs and (eventually) hit the
 * backend in Phase 8. Plural-form REST defaults; refined when wiring real saves.
 */
export const ENDPOINTS: Record<ResourceType, string> = {
    field: '/fields',
    form: '/forms',
    layout: '/layouts',
    display: '/displays',
    // Both input + display widgets share the `/fieldWidgets` endpoint;
    // discrimination is via the `widgetType` field on the document itself.
    inputWidget: '/fieldWidgets',
    displayWidget: '/fieldWidgets',
    entity: '/entities',
};

/**
 * Asserts SAVE_ORDER is a topological sort of REFERENCES: for every
 * `<type, ref>` edge, ref must appear before type in SAVE_ORDER.
 * Throws on misorder. Intended for unit tests and dev-mode checks.
 */
export function validateSaveOrder(): void {
    const indexOf = new Map<ResourceType, number>(SAVE_ORDER.map((t, i) => [t, i]));
    for (const [type, refs] of Object.entries(REFERENCES) as [ResourceType, ReferenceLocation[] | undefined][]) {
        if (!refs) continue;
        const typeIdx = indexOf.get(type);
        if (typeIdx === undefined) {
            throw new Error(`SAVE_ORDER missing type "${type}"`);
        }
        for (const r of refs) {
            const refIdx = indexOf.get(r.refType);
            if (refIdx === undefined) {
                throw new Error(`SAVE_ORDER missing referenced type "${r.refType}"`);
            }
            if (refIdx >= typeIdx) {
                throw new Error(
                    `SAVE_ORDER misordered: "${type}" references "${r.refType}" but "${r.refType}" is not saved first.`,
                );
            }
        }
    }
}

// ── HID rewriting ────────────────────────────────────────────────────

type PathSegment = { kind: 'key'; key: string } | { kind: 'each' };

function parsePath(path: string): PathSegment[] {
    const segments: PathSegment[] = [];
    for (const part of path.split('.')) {
        if (part.endsWith('[]')) {
            segments.push({ kind: 'key', key: part.slice(0, -2) });
            segments.push({ kind: 'each' });
        } else {
            segments.push({ kind: 'key', key: part });
        }
    }
    return segments;
}

function walkAndReplace(value: unknown, segments: PathSegment[], rewrite: Map<string, string>): unknown {
    if (segments.length === 0) {
        if (typeof value === 'string' && rewrite.has(value)) {
            return rewrite.get(value);
        }
        if (
            value !== null
            && typeof value === 'object'
            && '_hid' in value
            && typeof (value as { _hid: unknown })._hid === 'string'
            && rewrite.has((value as { _hid: string })._hid)
        ) {
            return { ...(value as object), _hid: rewrite.get((value as { _hid: string })._hid) };
        }
        return value;
    }
    if (value === null || value === undefined) return value;
    const [seg, ...rest] = segments;
    if (seg.kind === 'each') {
        if (Array.isArray(value)) {
            return value.map((item) => walkAndReplace(item, rest, rewrite));
        }
        // Object records (e.g. `entity.fields` keyed by name) need each-style
        // descent too so tempHid values get rewritten to real hids on save.
        if (value && typeof value === 'object') {
            const out: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(value)) {
                out[k] = walkAndReplace(v, rest, rewrite);
            }
            return out;
        }
        return value;
    }
    if (typeof value !== 'object' || Array.isArray(value)) return value;
    const obj = value as Record<string, unknown>;
    if (!(seg.key in obj)) return value;
    return { ...obj, [seg.key]: walkAndReplace(obj[seg.key], rest, rewrite) };
}

/**
 * Apply a `tempHid → realHid` map to all reference locations of a given type.
 * Returns a fresh data object; original is not mutated.
 */
export function rewriteRefs(type: ResourceType, data: unknown, rewrite: Map<string, string>): unknown {
    if (rewrite.size === 0) return data;
    const refs = REFERENCES[type];
    if (!refs || refs.length === 0) return data;
    let next: unknown = data;
    for (const ref of refs) {
        next = walkAndReplace(next, parsePath(ref.path), rewrite);
    }
    return next;
}
