import type { IValues } from 'herp-types';
import { Box, List, ListItemButton, ListItemText, Popover, Typography } from '@mui/material';
import AlternateEmailIcon from '@mui/icons-material/AlternateEmail';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
    $createTextNode,
    $getSelection,
    $isRangeSelection,
    $isTextNode,
    COMMAND_PRIORITY_LOW,
    KEY_DOWN_COMMAND,
} from 'lexical';
import { useEffect, useMemo, useRef, useState } from 'react';
import useContent from '../../../../utils/useContent';
import { $createMentionNode } from '../nodes/MentionNode';

interface MentionOption {
    userId: string;   // user hid, or "all"
    label: string;    // display name
}

// Trigger: an `@` at the start or after whitespace, followed by the (non-space,
// non-@) query. Keeps e-mail addresses (no leading space before @) from opening
// the popover.
const TRIGGER_RE = /(?:^|\s)@([^\s@]*)$/;

/**
 * `@`-triggered user mention typeahead. Lives inside a Lexical editor (DataInput
 * or the MDXEditor markdown widget — both expose `useLexicalComposerContext`).
 *
 * Reads the text before the caret on every editor update (rather than capturing
 * keystrokes) so the user can type normally; when it sees `@query` it opens a
 * popover of human users (+ a fixed `@all`). Selecting replaces the typed
 * `@query` with a `MentionNode`. Only armed when `allowMention` is set; no
 * toolbar button.
 */
export default function MentionTypeahead({ allowMention }: { allowMention: boolean }) {
    const [editor] = useLexicalComposerContext();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    const [selected, setSelected] = useState(0);

    const openRef = useRef(false);
    const selectedRef = useRef(0);
    const optionsRef = useRef<MentionOption[]>([]);
    const triggerLenRef = useRef(0);

    const { data: users } = useContent<IValues>(allowMention ? '/content/system/users' : undefined);

    const filtered = useMemo<MentionOption[]>(() => {
        const all: MentionOption = { userId: 'all', label: 'all' };
        const human = (users?.data ?? [])
            .filter((u) => {
                const t = (u as { userType?: unknown }).userType;
                return Array.isArray(t) ? t.includes('human') : t === 'human';
            })
            .map((u) => ({
                userId: String(u._hid),
                label: String((u as { realName?: unknown }).realName || (u as { username?: unknown }).username || u._hid),
            }));
        const list = [all, ...human];
        const q = query.trim().toLowerCase();
        return q ? list.filter((o) => o.label.toLowerCase().includes(q)) : list;
    }, [users, query]);

    useEffect(() => { optionsRef.current = filtered; }, [filtered]);
    useEffect(() => { selectedRef.current = selected; }, [selected]);
    useEffect(() => { openRef.current = open; }, [open]);

    const close = () => {
        setOpen(false);
        setQuery('');
        setSelected(0);
        setPos(null);
    };

    const select = (option: MentionOption | undefined) => {
        if (!option) { close(); return; }
        const len = triggerLenRef.current;
        editor.update(() => {
            const sel = $getSelection();
            if ($isRangeSelection(sel) && sel.isCollapsed()) {
                const node = sel.anchor.getNode();
                const offset = sel.anchor.offset;
                if ($isTextNode(node) && offset >= len && len > 0) {
                    // Select the typed `@query` so the inserted node replaces it.
                    sel.anchor.set(node.getKey(), offset - len, 'text');
                    sel.focus.set(node.getKey(), offset, 'text');
                }
            }
            const mention = $createMentionNode(option.userId, option.label);
            // Trailing space so the caret continues after the pill.
            sel?.insertNodes?.([mention, $createTextNode(' ')]);
        });
        close();
    };

    // Track `@query` before the caret on every update.
    useEffect(() => {
        if (!allowMention) return;
        return editor.registerUpdateListener(({ editorState }) => {
            const match = editorState.read<{ query: string; len: number } | null>(() => {
                const sel = $getSelection();
                if (!$isRangeSelection(sel) || !sel.isCollapsed()) return null;
                const node = sel.anchor.getNode();
                if (!$isTextNode(node)) return null;
                const before = node.getTextContent().slice(0, sel.anchor.offset);
                const m = TRIGGER_RE.exec(before);
                return m ? { query: m[1], len: m[1].length + 1 } : null;
            });
            if (match) {
                triggerLenRef.current = match.len;
                setQuery(match.query);
                if (!openRef.current) {
                    const domSel = window.getSelection();
                    if (domSel && domSel.rangeCount > 0) {
                        const rect = domSel.getRangeAt(0).getBoundingClientRect();
                        setPos({ top: rect.bottom, left: rect.left });
                    }
                    setOpen(true);
                }
                setSelected(0);
            } else if (openRef.current) {
                close();
            }
        });
    }, [editor, allowMention]); // eslint-disable-line react-hooks/exhaustive-deps

    // Keyboard nav only while open — everything else flows to normal typing.
    useEffect(() => {
        if (!allowMention) return;
        return editor.registerCommand<KeyboardEvent>(
            KEY_DOWN_COMMAND,
            (event) => {
                if (!openRef.current) return false;
                if (event.key === 'Escape') { event.preventDefault(); close(); return true; }
                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setSelected((i) => Math.min(i + 1, Math.max(optionsRef.current.length - 1, 0)));
                    return true;
                }
                if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setSelected((i) => Math.max(i - 1, 0));
                    return true;
                }
                if (event.key === 'Enter') {
                    event.preventDefault();
                    select(optionsRef.current[selectedRef.current]);
                    return true;
                }
                return false;
            },
            COMMAND_PRIORITY_LOW,
        );
    }, [editor, allowMention]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!open || !pos) return null;

    return (
        <Popover
            open
            anchorReference="anchorPosition"
            anchorPosition={pos}
            onClose={close}
            disableAutoFocus
            disableEnforceFocus
            disableRestoreFocus
            anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        >
            <Box sx={{ minWidth: 220, maxHeight: 280, overflow: 'auto' }}>
                <Typography variant="caption" color="text.secondary" sx={{ px: 1.5, pt: 1, display: 'block' }}>
                    @{query || 'mention'}
                </Typography>
                <List dense>
                    {filtered.length === 0 && (
                        <Box sx={{ px: 1.5, py: 1, color: 'text.secondary', fontSize: 13 }}>No users</Box>
                    )}
                    {filtered.map((o, i) => (
                        <ListItemButton
                            key={o.userId}
                            selected={i === selected}
                            onMouseDown={(e) => { e.preventDefault(); select(o); }}
                        >
                            <AlternateEmailIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                            <ListItemText primary={o.userId === 'all' ? 'all (everyone)' : o.label} />
                        </ListItemButton>
                    ))}
                </List>
            </Box>
        </Popover>
    );
}
