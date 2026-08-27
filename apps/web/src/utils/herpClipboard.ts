/**
 * Generic copy & paste envelope for herp values that travel through the
 * SYSTEM clipboard — copied from one widget, pasted into another (possibly on
 * another installation, via messenger, …). One JSON string, self-describing:
 *
 *   { "herp": "clipboard", "kind": "<what>", "version": 1, "payload": … }
 *
 * A widget offers copy for its value and intercepts the browser `paste`
 * event (Ctrl+V) for its `kind` — the paste event carries the clipboard text
 * without any permission (the keystroke IS the user gesture), which is the
 * one portable way to read the clipboard across browsers. There is
 * deliberately no paste button and no app-side clipboard store.
 */

const MARKER = 'clipboard';

interface IEnvelope {
    herp: typeof MARKER;
    kind: string;
    version: number;
    payload: unknown;
}

/** The clipboard text for a value — what `parseHerpClipboard` accepts back. */
export function buildHerpClipboardText(kind: string, payload: unknown): string {
    const envelope: IEnvelope = { herp: MARKER, kind, version: 1, payload };
    return JSON.stringify(envelope, null, 2);
}

/** Payload of a matching envelope, `undefined` for anything else — a paste
 *  that is not ours must fall through untouched. */
export function parseHerpClipboard(kind: string, text: string): unknown | undefined {
    const trimmed = text.trim();
    if (!trimmed.startsWith('{')) return undefined;
    try {
        const parsed = JSON.parse(trimmed) as Partial<IEnvelope>;
        if (parsed?.herp !== MARKER || parsed.kind !== kind) return undefined;
        return parsed.payload;
    } catch {
        return undefined;
    }
}

/** Writes the envelope to the system clipboard (call from a click handler —
 *  the write needs a user gesture). Resolves `false` when the browser
 *  refused. */
export async function copyHerpClipboard(kind: string, payload: unknown): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(buildHerpClipboardText(kind, payload));
        return true;
    } catch {
        return false;
    }
}

/**
 * Extracts a matching payload from a browser paste event, or `undefined`.
 * Pastes aimed at an editable element (a text input inside the same widget)
 * are never intercepted — they are the user typing, not a value transfer.
 */
export function payloadFromPasteEvent(kind: string, event: React.ClipboardEvent): unknown | undefined {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"]')) return undefined;
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return undefined;
    return parseHerpClipboard(kind, text);
}
