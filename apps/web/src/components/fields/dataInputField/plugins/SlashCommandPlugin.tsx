import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { COMMAND_PRIORITY_LOW, KEY_DOWN_COMMAND } from "lexical";
import { useEffect, useRef } from "react";

type SlashCommandPluginProps = {
    onOpen: (anchorEl: HTMLElement, query: string) => void;
    onClose: () => void;
    onQueryChange: (query: string) => void;
    isOpen: boolean;
};

export default function SlashCommandPlugin({ onOpen, onClose, onQueryChange, isOpen }: SlashCommandPluginProps): JSX.Element | null {
    const [editor] = useLexicalComposerContext();
    const isOpenRef = useRef(false);
    const queryRef = useRef('');

    // Sync internal ref with external open state (e.g. when Popover closes externally)
    useEffect(() => {
        isOpenRef.current = isOpen;
        if (!isOpen) {
            queryRef.current = '';
        }
    }, [isOpen]);

    useEffect(() => {
        const removeKeyDown = editor.registerCommand(
            KEY_DOWN_COMMAND,
            (event: KeyboardEvent) => {
                // Open on `/`
                if (event.key === '/' && !isOpenRef.current) {
                    event.preventDefault();
                    isOpenRef.current = true;
                    queryRef.current = '';

                    const selection = window.getSelection();
                    if (selection && selection.rangeCount > 0) {
                        const range = selection.getRangeAt(0);
                        const rect = range.getBoundingClientRect();

                        const anchor = document.createElement('span');
                        anchor.style.position = 'fixed';
                        anchor.style.left = `${rect.left}px`;
                        anchor.style.top = `${rect.bottom}px`;
                        anchor.style.width = '1px';
                        anchor.style.height = '1px';
                        document.body.appendChild(anchor);

                        onOpen(anchor, '');
                    }
                    return true;
                }

                // While open: capture typed characters as search query
                if (isOpenRef.current) {
                    if (event.key === 'Escape') {
                        isOpenRef.current = false;
                        queryRef.current = '';
                        onClose();
                        return true;
                    }

                    if (event.key === 'Backspace') {
                        if (queryRef.current.length > 0) {
                            queryRef.current = queryRef.current.slice(0, -1);
                            onQueryChange(queryRef.current);
                        } else {
                            // Backspace on empty query closes the selector
                            isOpenRef.current = false;
                            onClose();
                        }
                        event.preventDefault();
                        return true;
                    }

                    // Single printable character
                    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
                        event.preventDefault();
                        queryRef.current += event.key;
                        onQueryChange(queryRef.current);
                        return true;
                    }
                }

                return false;
            },
            COMMAND_PRIORITY_LOW,
        );

        return removeKeyDown;
    }, [editor, onOpen, onClose, onQueryChange]);

    return null;
}
