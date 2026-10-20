import type { IWorkflowTaskPresentation } from "./workflowTask.js";
import { workflowTaskPresentation, WORKFLOW_TASK_PRESENTATION_MAX_NAME_LENGTH } from "./workflowTask.js";

/**
 * @file The `scanner` presentation of a workflow form task (Scan code node): the typed hint on top
 * of the generic {@link IWorkflowTaskPresentation}, the code formats (expo-camera barcode type
 * names), the safe-pattern rule and the tolerant reader clients use. The hint never changes
 * validation: a client that renders the scanner submits the task's form values the normal way, and
 * a client that does not know the renderer shows the form (a keyboard-wedge scanner types into it).
 * Dependency-free on purpose: `herp-types/mobile` re-exports it (see `mobile.test.ts`).
 */

/** Renderer name of the scanner presentation (`IWorkflowTaskPresentation.renderer`). */
export const WORKFLOW_TASK_SCANNER_RENDERER = 'scanner';

/**
 * Code formats a scanner may be limited to — the expo-camera barcode type names, so the phone
 * passes them on unchanged. An empty or absent list means every format.
 */
export const WORKFLOW_CODE_FORMATS = [
    'qr', 'code128', 'code39', 'code93', 'ean13', 'ean8', 'upc_a', 'upc_e',
    'itf14', 'codabar', 'datamatrix', 'pdf417', 'aztec',
] as const;
export type WorkflowCodeFormat = (typeof WORKFLOW_CODE_FORMATS)[number];

/** Whether a value is one of the {@link WORKFLOW_CODE_FORMATS}. */
export function isWorkflowCodeFormat(raw: unknown): raw is WorkflowCodeFormat {
    return (WORKFLOW_CODE_FORMATS as ReadonlyArray<unknown>).includes(raw);
}

/** Longest accepted scanner pattern (source characters). */
export const WORKFLOW_SCAN_PATTERN_MAX_LENGTH = 200;

/**
 * Scanner hints of a scanner presentation (`IWorkflowTaskPresentation.options`). They only help
 * the scanner pick the right code; content checks belong in the workflow.
 */
export interface IWorkflowTaskScannerOptions extends Record<string, unknown> {
    /** Form field the scanner writes the detected code format to. */
    formatField?: string;
    /** Formats the scanner looks for; absent = every format. */
    formats?: WorkflowCodeFormat[];
    /** Regular expression (source, no flags) a code must match IN FULL to be taken; a scanner keeps
     *  looking on a mismatch. Always passes {@link workflowScanPatternProblem}. */
    pattern?: string;
}

/** A form task's presentation hint read as a scanner (see {@link workflowTaskScannerPresentation}). */
export interface IWorkflowTaskScannerPresentation extends IWorkflowTaskPresentation {
    renderer: typeof WORKFLOW_TASK_SCANNER_RENDERER;
    /** Form field the scanned code is written to. */
    field: string;
    options: IWorkflowTaskScannerOptions;
}

/** Quantifier at `index` (`*`, `+`, `?` or a well-formed `{n}`, `{n,}`, `{n,m}`), or undefined. */
function quantifierAt(pattern: string, index: number): { length: number; variable: boolean; repeats: boolean } | undefined {
    const char = pattern[index];
    if (char === '*' || char === '+') return { length: 1, variable: true, repeats: true };
    if (char === '?') return { length: 1, variable: true, repeats: false };
    if (char !== '{') return undefined;
    const brace = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(index));
    if (!brace) return undefined;
    const min = Number(brace[1]);
    const max = brace[2] === undefined ? min : brace[3] === '' ? Infinity : Number(brace[3]);
    return { length: brace[0].length, variable: max !== min, repeats: max > 1 };
}

/** Longest code a scanner pattern is tested against: a longer code never matches a pattern. The
 *  cap bounds the polynomial backtracking shapes {@link workflowScanPatternProblem} lets through. */
export const WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH = 256;

/** Whether two back-to-back variable-quantified atoms (source text) can match the same character —
 *  a rough check: the same atom, or either one is `.`. */
function atomsOverlap(first: string, second: string): boolean {
    return first === second || first === '.' || second === '.';
}

/**
 * Why a scanner pattern is refused, or undefined when it is usable: too long, does not compile,
 * or an obvious catastrophic shape for a backtracking engine — a backreference, a lookaround, a
 * group that is itself repeated and contains a variable quantifier (`*`, `+`, `?`, `{n,m}`;
 * `(a+)+`, `(ab?)*`, `(\d+){2}`) or an alternation (`(\d|\d{2})+`, `(a|aa)*`), or the same atom
 * (or `.`) variable-quantified twice back to back (`\d+\d+`, `.*.*`). A fixed count inside
 * (`(\d{3}-){2}`), an optional group (`(-\d+)?`) and an alternation in a group that is not
 * repeated (`(?:LOT|SN)\d{4,8}`) are fine. A heuristic syntactic rule, not a proof: it keeps
 * typical code patterns usable and rejects the classic exponential shapes; the remaining
 * polynomial ones are bounded by {@link WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH}.
 */
export function workflowScanPatternProblem(pattern: string): string | undefined {
    if (pattern.length > WORKFLOW_SCAN_PATTERN_MAX_LENGTH) {
        return `is longer than ${WORKFLOW_SCAN_PATTERN_MAX_LENGTH} characters`;
    }
    try {
        new RegExp(pattern);
    } catch (error) {
        return `does not compile (${error instanceof Error ? error.message : String(error)})`;
    }
    // Per open group: does it contain a variable quantifier / an alternation? Index 0 is the whole pattern.
    const groups: Array<{ variable: boolean; alternation: boolean }> = [{ variable: false, alternation: false }];
    // What a quantifier at the current position applies to.
    let previous: 'none' | 'atom' | 'quantifier' | { variableInside: boolean; alternationInside: boolean } = 'none';
    // The current atom's source (undefined for a group) and the variable-quantified atom right before it.
    let atom: { source: string | undefined; before: string | undefined } = { source: undefined, before: undefined };
    // Source of the variable-quantified atom that ends right here (undefined when none or a group).
    let variableRun: string | undefined;
    const startAtom = (source: string | undefined): void => {
        atom = { source, before: variableRun };
        variableRun = undefined;
    };
    let index = 0;
    while (index < pattern.length) {
        const char = pattern[index];
        if (char === '\\') {
            const next = pattern[index + 1] ?? '';
            if (/[1-9]/.test(next) || (next === 'k' && pattern[index + 2] === '<')) {
                return 'uses a backreference';
            }
            startAtom(pattern.slice(index, index + 2));
            previous = 'atom';
            index += 2;
            continue;
        }
        if (char === '[') {
            const start = index;
            index += 1;
            while (index < pattern.length && pattern[index] !== ']') index += pattern[index] === '\\' ? 2 : 1;
            index += 1;
            startAtom(pattern.slice(start, index));
            previous = 'atom';
            continue;
        }
        if (char === '(') {
            if (pattern[index + 1] === '?') {
                const kind = pattern.slice(index + 2, index + 4);
                if (kind.startsWith('=') || kind.startsWith('!') || kind === '<=' || kind === '<!') {
                    return 'uses a lookahead or lookbehind';
                }
                if (kind.startsWith(':')) index += 3;
                else if (kind.startsWith('<')) index = pattern.indexOf('>', index) + 1;
                else index += 2;
            } else {
                index += 1;
            }
            groups.push({ variable: false, alternation: false });
            previous = 'none';
            variableRun = undefined;
            continue;
        }
        if (char === ')') {
            const inside = groups.pop() ?? { variable: false, alternation: false };
            const parent = groups[groups.length - 1];
            if (inside.variable) parent.variable = true;
            if (inside.alternation) parent.alternation = true;
            previous = { variableInside: inside.variable, alternationInside: inside.alternation };
            startAtom(undefined);
            index += 1;
            continue;
        }
        const quantifier = quantifierAt(pattern, index);
        if (quantifier) {
            // `?` right after a quantifier makes it lazy — not a quantifier of its own.
            if (previous === 'quantifier' && char === '?') {
                index += 1;
                continue;
            }
            if (typeof previous === 'object' && quantifier.repeats) {
                if (previous.variableInside) return 'repeats a group that contains a variable quantifier (nested quantifiers)';
                if (previous.alternationInside) return 'repeats a group that contains an alternation (use a character class like [A-Z0-9] instead)';
            }
            if (quantifier.variable) {
                if (atom.source !== undefined && atom.before !== undefined && atomsOverlap(atom.before, atom.source)) {
                    return 'quantifies overlapping atoms back to back (like \\d+\\d+ or .*.*)';
                }
                groups[groups.length - 1].variable = true;
                variableRun = atom.source;
            } else {
                variableRun = undefined;
            }
            previous = 'quantifier';
            index += quantifier.length;
            continue;
        }
        if (char === '|') {
            groups[groups.length - 1].alternation = true;
            previous = 'none';
            variableRun = undefined;
        } else {
            startAtom(char);
            previous = 'atom';
        }
        index += 1;
    }
    return undefined;
}

/** Whether a code matches a scanner pattern IN FULL; no pattern (or an unusable one) matches
 *  everything — the pattern is a hint, never a gate. A code longer than
 *  {@link WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH} never matches a usable pattern. */
export function workflowScanPatternMatches(pattern: string | undefined, code: string): boolean {
    if (pattern === undefined || workflowScanPatternProblem(pattern) !== undefined) return true;
    if (code.length > WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH) return false;
    return new RegExp(`^(?:${pattern})$`).test(code);
}

function optionName(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const name = raw.trim();
    return name.length > 0 && name.length <= WORKFLOW_TASK_PRESENTATION_MAX_NAME_LENGTH ? name : undefined;
}

/**
 * The scanner presentation of a stored task, read tolerantly: undefined unless the presentation
 * names the `scanner` renderer and a `field` (the client then shows the form). Unknown formats
 * drop (none left = every format), an unusable `formatField` drops, and a pattern that fails
 * {@link workflowScanPatternProblem} drops (scan without it rather than never accept a code).
 */
export function workflowTaskScannerPresentation(raw: unknown): IWorkflowTaskScannerPresentation | undefined {
    const presentation = workflowTaskPresentation(raw);
    if (!presentation || presentation.renderer !== WORKFLOW_TASK_SCANNER_RENDERER || !presentation.field) return undefined;
    const options = presentation.options ?? {};
    const formatField = optionName(options.formatField);
    const formats = Array.isArray(options.formats)
        ? [...new Set(options.formats.filter(isWorkflowCodeFormat))]
        : [];
    const pattern = typeof options.pattern === 'string' && options.pattern.length > 0
        && workflowScanPatternProblem(options.pattern) === undefined
        ? options.pattern
        : undefined;
    return {
        renderer: WORKFLOW_TASK_SCANNER_RENDERER,
        field: presentation.field,
        options: {
            ...(formatField ? { formatField } : {}),
            ...(formats.length > 0 ? { formats } : {}),
            ...(pattern !== undefined ? { pattern } : {}),
        },
    };
}
