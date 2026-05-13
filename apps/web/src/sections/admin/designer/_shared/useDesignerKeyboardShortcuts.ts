import { useEffect } from 'react';

/**
 * Designer-wide keyboard shortcuts. Wired on window so the handler fires
 * regardless of which DOM element has focus — but each shortcut is gated
 * by sensible rules so it doesn't fire mid-typing:
 *
 *   - **Cmd/Ctrl+S** — save: ALWAYS fires (overrides browser's "save
 *     page" too). Even when typing in an input the user's intent is
 *     unambiguous.
 *   - **Delete / Backspace** — delete selected: ONLY fires when no
 *     input/textarea/contentEditable has focus; otherwise we'd eat the
 *     normal text-editing keystroke.
 *   - **Escape** — deselect: ONLY fires when no input has focus, so a
 *     user pressing Esc to dismiss a focused field/autocomplete keeps
 *     the native behaviour.
 *
 * Undo/redo (Cmd+Z / Cmd+Shift+Z / Cmd+Y) live in
 * `useDesignerHistoryShortcuts` and are deliberately *not* duplicated
 * here — they fire regardless of focus context (matches every editor).
 */
export function useDesignerKeyboardShortcuts({
    onSave,
    onDeleteSelected,
    onEscape,
}: {
    onSave?: () => void;
    onDeleteSelected?: () => void;
    onEscape?: () => void;
}) {
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            const isMod = e.metaKey || e.ctrlKey;

            if (isMod && (e.key === 's' || e.key === 'S')) {
                e.preventDefault();
                onSave?.();
                return;
            }

            const inInput = isEditingInput(e.target);

            if (!inInput && (e.key === 'Delete' || e.key === 'Backspace')) {
                if (onDeleteSelected) {
                    e.preventDefault();
                    onDeleteSelected();
                }
                return;
            }

            if (!inInput && e.key === 'Escape') {
                if (onEscape) {
                    e.preventDefault();
                    onEscape();
                }
                return;
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [onSave, onDeleteSelected, onEscape]);
}

function isEditingInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    return false;
}
