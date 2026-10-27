import type { MobileScreen, MobileTaskButton } from "herp-types/mobile";
import type { NativeTaskView } from "./taskPresentation";

/**
 * @file The WebView stack over the home screen (plan §4/§5). Pure state functions: every operation
 * returns a new stack and the host renders `entries` in order, keyed by `key`, so a WebView keeps
 * its instance while it moves from hidden to visible.
 *
 * - At most `MAX_VISIBLE_DEPTH` visible pages: a task and a display it navigated to.
 * - At most one hidden, prewarmed page (`visible: false`, no screen yet). It is always the last
 *   entry; it gets its screen when a task is revealed.
 * - A visible page is `continuing` after its task was submitted: it stays under a native
 *   "Continuing…" overlay until the next task swaps in or the run ends.
 * - A task rendered natively (the code scanner, the camera, the document scanner) is a visible
 *   entry with `native` set and no WebView. It never takes the prewarmed page, which stays hidden
 *   for the task's form ("Type code" reveals it); a following native task of the same kind takes
 *   its entry over (same key), so the scanner's camera keeps running between two scans. It may
 *   carry task buttons it offers besides its own action (the custom buttons) and the standard
 *   submit button it draws (the camera's and the document scanner's hand-over).
 */

export const MAX_VISIBLE_DEPTH = 2;

export interface IWebEntry {
    key: string;
    /** Undefined while the page is prewarmed: `init` waits for it. Set once per page. */
    screen: MobileScreen | undefined;
    visible: boolean;
    continuing: boolean;
    /** A task rendered natively instead of a WebView (always visible, screen = the task). */
    native?: INativeEntry;
}

/** What a native entry renders: the view, the task's heading and its extra buttons. */
export interface INativeEntry {
    view: NativeTaskView;
    title: string;
    description?: string;
    /** Task buttons the view offers besides its own action; each completes the task without values. */
    buttons?: MobileTaskButton[];
    /** The task's standard submit button when the view draws it (the camera, the document scanner); the scanner's code submits instead. */
    submit?: MobileTaskButton;
}

export interface IWebStack {
    entries: readonly IWebEntry[];
    /** Source of entry keys; a new WebView always gets a new key. */
    nextId: number;
}

export const EMPTY_STACK: IWebStack = Object.freeze({ entries: Object.freeze([]), nextId: 1 });

function newEntry(stack: IWebStack, screen: MobileScreen | undefined, visible: boolean): [IWebEntry, number] {
    return [{ key: `web-${stack.nextId}`, screen, visible, continuing: false }, stack.nextId + 1];
}

export function visibleEntries(stack: IWebStack): IWebEntry[] {
    return stack.entries.filter((entry) => entry.visible);
}

export function hiddenEntry(stack: IWebStack): IWebEntry | undefined {
    return stack.entries.find((entry) => !entry.visible);
}

/** The visible page on top, the one back and the iOS bar act on. */
export function topEntry(stack: IWebStack): IWebEntry | undefined {
    const visible = visibleEntries(stack);
    return visible[visible.length - 1];
}

export function findEntry(stack: IWebStack, key: string): IWebEntry | undefined {
    return stack.entries.find((entry) => entry.key === key);
}

/**
 * Whether the bottom visible page shows an earlier task of the run while its job already waits on
 * `nextTaskHid`: a job waits on one task at a time, so that earlier task is completed — on this
 * phone (its `submitted` may still be on the way) or anywhere else — and the page can give way to
 * the next task right away instead of holding it back.
 */
export function pageShowsEarlierTask(stack: IWebStack, runTaskHid: string | undefined, nextTaskHid: string): boolean {
    if (!runTaskHid || runTaskHid === nextTaskHid) return false;
    const bottom = visibleEntries(stack)[0];
    return bottom?.screen?.kind === "task" && bottom.screen.taskHid === runTaskHid;
}

/** A visible page the user is working in (not under "Continuing…"). */
export function hasActivePage(stack: IWebStack): boolean {
    return stack.entries.some((entry) => entry.visible && !entry.continuing);
}

/** Adds the hidden page unless there is one. */
export function prewarm(stack: IWebStack): IWebStack {
    if (hiddenEntry(stack)) return stack;
    const [entry, nextId] = newEntry(stack, undefined, false);
    return { entries: [...stack.entries, entry], nextId };
}

export function dropHidden(stack: IWebStack): IWebStack {
    if (!hiddenEntry(stack)) return stack;
    return { ...stack, entries: stack.entries.filter((entry) => entry.visible) };
}

/**
 * Shows a task (or any screen) as the only visible page. The prewarmed page takes it when there
 * is one, so its already loaded bundle is used; every other visible page is dropped — the chain
 * swaps the submitted task for the next one without passing home.
 */
export function reveal(stack: IWebStack, screen: MobileScreen): IWebStack {
    const hidden = hiddenEntry(stack);
    if (hidden) {
        return { ...stack, entries: [{ ...hidden, screen, visible: true, continuing: false }] };
    }
    const [entry, nextId] = newEntry(stack, screen, true);
    return { entries: [entry], nextId };
}

/**
 * Shows a task rendered natively as the only visible entry. The prewarmed page stays hidden (the
 * task's form may still be asked for); a visible native entry of the same kind is taken over with
 * its key, every other visible page is dropped.
 */
export function showNative(stack: IWebStack, screen: MobileScreen, native: INativeEntry): IWebStack {
    const visible = visibleEntries(stack);
    const hidden = stack.entries.filter((entry) => !entry.visible);
    const only = visible.length === 1 ? visible[0] : undefined;
    if (only?.native && only.native.view.kind === native.view.kind) {
        return { ...stack, entries: [{ ...only, screen, native, continuing: false }, ...hidden] };
    }
    const [entry, nextId] = newEntry(stack, screen, true);
    return { entries: [{ ...entry, native }, ...hidden], nextId };
}

/**
 * A page asked for another screen (`navigate`): from a task it pushes the display on top, from a
 * display it replaces that page with a new one. Pages that are not visible cannot navigate.
 */
export function navigate(stack: IWebStack, fromKey: string, screen: MobileScreen): IWebStack {
    const from = findEntry(stack, fromKey);
    if (!from || !from.visible || from.continuing || from.native) return stack;
    const [entry, nextId] = newEntry(stack, screen, true);
    const visible = visibleEntries(stack);
    const hidden = stack.entries.filter((candidate) => !candidate.visible);
    const index = visible.findIndex((candidate) => candidate.key === fromKey);

    if (from.screen?.kind === "display" || visible.length >= MAX_VISIBLE_DEPTH) {
        // Replace the page (and anything above it) with the new one.
        const kept = from.screen?.kind === "display" ? visible.slice(0, index) : visible.slice(0, MAX_VISIBLE_DEPTH - 1);
        return { entries: [...kept, entry, ...hidden], nextId };
    }
    return { entries: [...visible.slice(0, index + 1), entry, ...hidden], nextId };
}

/** Removes a page and every visible page above it. */
export function pop(stack: IWebStack, key: string): IWebStack {
    const entry = findEntry(stack, key);
    if (!entry) return stack;
    if (!entry.visible) return dropHidden(stack);
    const visible = visibleEntries(stack);
    const index = visible.findIndex((candidate) => candidate.key === key);
    const hidden = stack.entries.filter((candidate) => !candidate.visible);
    return { ...stack, entries: [...visible.slice(0, index), ...hidden] };
}

export function markContinuing(stack: IWebStack, key: string): IWebStack {
    const entry = findEntry(stack, key);
    if (!entry || !entry.visible || entry.continuing) return stack;
    return { ...stack, entries: stack.entries.map((candidate) => (candidate.key === key ? { ...candidate, continuing: true } : candidate)) };
}

/** Drops the pages under "Continuing…" (and what is above them). */
export function dropContinuing(stack: IWebStack): IWebStack {
    const visible = visibleEntries(stack);
    const index = visible.findIndex((entry) => entry.continuing);
    if (index < 0) return stack;
    const hidden = stack.entries.filter((candidate) => !candidate.visible);
    return { ...stack, entries: [...visible.slice(0, index), ...hidden] };
}

/** Back to home: no visible and no hidden page. Keeps the key counter. */
export function clear(stack: IWebStack): IWebStack {
    return stack.entries.length === 0 ? stack : { ...stack, entries: [] };
}
