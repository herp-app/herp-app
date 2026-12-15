import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Dialog, IconButton, Tooltip } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useAtomValue, useSetAtom } from 'jotai';
import T from '../../components/translation/Translation';
import { modalStackAtom, updateModalAtom, type ModalEntry } from './modalStore';
import { modalPaperSx } from './Modal';

/**
 * @file The one frame of the global modal stack: an MUI Dialog with the path bar and a slot per
 * open modal, into which each `<Modal>` portals its content.
 */

/**
 * Single frame for the whole modal stack. Renders one MUI `<Dialog>`; the path
 * bar (tab/breadcrumb mix) shows the open chain, and each modal's content is
 * portalled into its slot (all kept mounted, only the top one visible, so
 * inactive modals keep their state). Mounted once at the app root.
 */
export default function ModalRoot() {
    const stack = useAtomValue(modalStackAtom);
    const [busy, setBusy] = useState(false);
    const [resizing, setResizing] = useState(false);

    // Latest stack in a ref so the async close walk reads live entries even as
    // owners pop themselves during the sequence.
    const stackRef = useRef<ModalEntry[]>(stack);
    stackRef.current = stack;

    // When the active modal's SIZE changes (switching stack levels), hide the
    // content for the duration of the frame-resize animation so it doesn't
    // reflow/jitter mid-transition — it fades back in at the new size.
    const topEntry = stack[stack.length - 1];
    const sizeKey = topEntry
        ? (typeof topEntry.size === 'string' ? topEntry.size : `${topEntry.size.width ?? ''}x${topEntry.size.height ?? ''}`)
        : '';
    const prevSizeRef = useRef(sizeKey);
    useEffect(() => {
        if (prevSizeRef.current === sizeKey) return;
        prevSizeRef.current = sizeKey;
        if (!sizeKey) return; // stack emptied — nothing to animate
        setResizing(true);
        const id = setTimeout(() => setResizing(false), 240);
        return () => clearTimeout(id);
    }, [sizeKey]);

    // Drag-to-move — the whole stack shares one frame, so dragging the path bar
    // moves it. Offset resets when the stack fully closes so the next modal
    // opens centred.
    const [pos, setPos] = useState({ x: 0, y: 0 });
    useEffect(() => {
        if (stack.length === 0) setPos({ x: 0, y: 0 });
    }, [stack.length]);
    const dragStart = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
    const startDrag = useCallback((e: React.PointerEvent) => {
        if (e.button !== 0) return;
        dragStart.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y };
        const onMove = (ev: PointerEvent) => {
            const s = dragStart.current;
            if (!s) return;
            setPos({ x: s.x + (ev.clientX - s.px), y: s.y + (ev.clientY - s.py) });
        };
        const onUp = () => {
            dragStart.current = null;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    }, [pos.x, pos.y]);

    /** Close every modal above `targetIndex` (exclusive), honouring each one's
     *  `canClose` guard top-down. A veto aborts the whole action. */
    const closeDownTo = useCallback(async (targetIndex: number) => {
        if (busy) return;
        setBusy(true);
        try {
            const current = stackRef.current;
            for (let i = current.length - 1; i > targetIndex; i--) {
                const ok = await current[i].canClose?.();
                if (ok === false) return; // vetoed → abort
            }
            // Guards passed — close top-down. Owners flip their own `open`,
            // which unregisters the entry.
            for (let i = current.length - 1; i > targetIndex; i--) {
                current[i].onClose?.();
            }
        } finally {
            setBusy(false);
        }
    }, [busy]);

    if (stack.length === 0) return null;
    const top = stack[stack.length - 1];
    const closeTop = () => { void closeDownTo(stack.length - 2); };

    return (
        <Dialog
            open
            maxWidth={false}
            // The content of a modal is portalled in from its owner's React tree, so the focus
            // events of a popup it portals to the body (a herp-ui Select's list, a menu) never pass
            // through this Dialog. MUI's focus trap would pull the focus back and close the popup
            // before a click lands. Like the DataInput popover, the trap does not enforce focus.
            disableEnforceFocus
            // Whether a backdrop click closes is the *top* modal's choice (`closeOnBackdrop`) —
            // it is the one such a click would tear down. Escape and the X always reach closeTop,
            // which walks the stack's canClose guards.
            onClose={(_event, reason) => {
                if (reason === 'backdropClick' && !top.closeOnBackdrop) return;
                closeTop();
            }}
            PaperProps={{
                sx: {
                    ...modalPaperSx(top.size),
                    display: 'flex', flexDirection: 'column', m: 2,
                    // Drag offset (path bar is the handle).
                    transform: `translate(${pos.x}px, ${pos.y}px)`,
                    // A thin light border lifts the frame off the backdrop —
                    // shadow alone reads too low-contrast in dark mode.
                    border: '1px solid',
                    borderColor: (theme) => (theme.palette.mode === 'dark' ? theme.palette.grey[700] : theme.palette.grey[300]),
                    // Animate frame resize as the active modal (and thus the
                    // size) changes, instead of hard-jumping between stack levels.
                    transition: 'width 0.22s ease, height 0.22s ease, max-width 0.22s ease, max-height 0.22s ease',
                },
            }}
        >
            {/* Path bar — tab/breadcrumb mix over the open chain. Styled after
                the app's TabBar: tab-like crumbs joined by a `›` chevron, the
                active one underlined in the primary colour. */}
            <Box
                onPointerDown={startDrag}
                sx={{
                    display: 'flex', alignItems: 'stretch', minHeight: 40,
                    borderBottom: 1, borderColor: 'divider', bgcolor: 'background.default',
                    flexShrink: 0, pr: 1, cursor: 'move', touchAction: 'none',
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'stretch', flexGrow: 1, minWidth: 0, overflowX: 'auto' }}>
                    {stack.map((entry, i) => {
                        const active = i === stack.length - 1;
                        return (
                            <Fragment key={entry.id}>
                                {i > 0 && (
                                    <Box sx={{ display: 'flex', alignItems: 'center', color: 'text.disabled' }}>
                                        <ChevronRightIcon fontSize="small" />
                                    </Box>
                                )}
                                <Box
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={active || busy ? undefined : () => { void closeDownTo(i); }}
                                    sx={{
                                        display: 'flex', alignItems: 'center', px: 1.5,
                                        fontSize: 13, whiteSpace: 'nowrap', userSelect: 'none', flexShrink: 0,
                                        cursor: active ? 'default' : 'pointer',
                                        color: active ? 'text.primary' : 'text.secondary',
                                        fontWeight: active ? 600 : 400,
                                        borderBottomWidth: 2, borderBottomStyle: 'solid',
                                        borderBottomColor: active ? 'primary.main' : 'transparent',
                                        '&:hover': active ? undefined : { color: 'text.primary', bgcolor: 'action.hover' },
                                    }}
                                >
                                    {entry.label}
                                </Box>
                            </Fragment>
                        );
                    })}
                </Box>
                <Box onPointerDown={(e) => e.stopPropagation()} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: 1, flexShrink: 0, cursor: 'default' }}>
                    {top.actions}
                    {top.showApply !== false && (
                        <Button
                            variant="contained"
                            color="primary"
                            size="small"
                            disableElevation
                            onClick={() => top.onApply?.()}
                            sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
                        >
                            {top.applyLabel ? top.applyLabel : <T>Apply</T>}
                        </Button>
                    )}
                    {top.showClose !== false && (
                        <Tooltip title={<T>Close without applying</T>}>
                            <IconButton size="small" onClick={closeTop}>
                                <CloseIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    )}
                </Box>
            </Box>

            {/* Content slots — every modal keeps its slot (and thus its state);
                only the top one is visible. The visible slot is in-flow (flex
                item) so auto-height modals get their height from it; hidden
                slots use display:none (stay mounted, contribute no height).
                Content fades out during a frame resize to avoid mid-animation
                reflow. */}
            <Box
                sx={{
                    flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column',
                    opacity: resizing ? 0 : 1,
                    transition: resizing ? 'none' : 'opacity 0.16s ease 0.06s',
                }}
            >
                {stack.map((entry, i) => (
                    <ModalSlot key={entry.id} id={entry.id} visible={i === stack.length - 1} />
                ))}
            </Box>
        </Dialog>
    );
}

/** One portal target. Registers its DOM node as the entry's container so the
 *  owning `<Modal>` can portal its children here. */
function ModalSlot({ id, visible }: { id: string; visible: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    const update = useSetAtom(updateModalAtom);
    useEffect(() => {
        update({ id, container: ref.current });
    }, [id, update]);
    return (
        <Box
            ref={ref}
            sx={{
                display: visible ? 'flex' : 'none',
                flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'auto',
            }}
        />
    );
}
