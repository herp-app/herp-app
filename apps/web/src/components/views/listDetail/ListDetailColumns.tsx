import { useRef, useState } from "react";
import { Box } from "@mui/material";
import { atom, useAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { useDrag } from "react-use-gesture";
import { useT } from "../../translation/Translation";

/**
 * @file The two columns of a list + detail view: the list on the left, the record on the right and
 * the divider between them, dragged with the pointer or moved with the arrow keys. The list's share
 * of the width is remembered per view in this browser (localStorage, written when a drag ends).
 */

const STORAGE_PREFIX = "herp.listDetail.listShare.";
/** The list's share of the width before anybody moved the divider. */
export const DEFAULT_LIST_SHARE = 0.3;
const MIN_SHARE = 0.15;
const MAX_SHARE = 0.75;
/** One arrow key press moves the divider by this share. */
const KEY_STEP = 0.02;
/** Neither column gets narrower than this, whatever the share says. */
const MIN_LIST_PX = 220;
const MIN_DETAIL_PX = 320;

/** The share kept within its bounds — and, given the columns' width, within the columns' minimums. */
export function clampListShare(share: number, width?: number): number {
    let low = MIN_SHARE;
    let high = MAX_SHARE;
    if (width && width > MIN_LIST_PX + MIN_DETAIL_PX) {
        low = Math.max(low, MIN_LIST_PX / width);
        high = Math.min(high, 1 - MIN_DETAIL_PX / width);
    }
    return Math.min(Math.max(share, low), Math.max(low, high));
}

function readShare(storageKey: string): number | undefined {
    try {
        const stored = Number(window.localStorage.getItem(STORAGE_PREFIX + storageKey));
        return Number.isFinite(stored) && stored > 0 ? clampListShare(stored) : undefined;
    } catch {
        return undefined; // no storage (private window, blocked site data): the default holds
    }
}

function writeShare(storageKey: string, share: number): void {
    try {
        window.localStorage.setItem(STORAGE_PREFIX + storageKey, share.toFixed(3));
    } catch {
        // storage unavailable — the share still holds for this page
    }
}

/** One remembered share per view, shared by every instance of the view on the page. */
const listShareAtoms = atomFamily((storageKey: string) => {
    // Unset until moved here; until then the stored share (read when asked — another store, a
    // later page, may have written it since this atom was made).
    const base = atom<number | undefined>(undefined);
    return atom(
        (get) => get(base) ?? readShare(storageKey),
        (_get, set, share: number) => {
            set(base, share);
            writeShare(storageKey, share);
        },
    );
});

type Props = {
    /** Where the share is remembered (one per view). */
    storageKey: string;
    list: React.ReactNode;
    detail: React.ReactNode;
};

export default function ListDetailColumns({ storageKey, list, detail }: Props) {
    const t = useT();
    const [stored, setStored] = useAtom(listShareAtoms(storageKey));
    // While a drag runs, the share lives here; it is stored once the drag ends.
    const [dragging, setDragging] = useState<number | undefined>(undefined);
    const share = dragging ?? stored ?? DEFAULT_LIST_SHARE;
    const columns = useRef<HTMLDivElement>(null);
    const startShare = useRef(share);
    const width = () => columns.current?.getBoundingClientRect().width ?? 0;

    const bind = useDrag(({ first, last, movement: [mx] }) => {
        const total = width();
        if (!total) return;
        if (first) startShare.current = share;
        const next = clampListShare(startShare.current + mx / total, total);
        if (last) {
            setDragging(undefined);
            setStored(next);
        } else {
            setDragging(next);
        }
    });

    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const step = event.key === "ArrowLeft" ? -KEY_STEP : KEY_STEP;
        setStored(clampListShare(share + step, width()));
    };

    return <Box ref={columns} sx={{ display: "flex", height: "100%", minHeight: 0, minWidth: 0 }}>
        <Box sx={{ width: `${share * 100}%`, minWidth: MIN_LIST_PX, flexShrink: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
            {list}
        </Box>
        <Box
            {...bind()}
            role="separator"
            aria-orientation="vertical"
            aria-label={t("Width of the list")}
            aria-valuenow={Math.round(share * 100)}
            aria-valuemin={Math.round(MIN_SHARE * 100)}
            aria-valuemax={Math.round(MAX_SHARE * 100)}
            tabIndex={0}
            onKeyDown={onKeyDown}
            sx={{
                width: 9,
                flexShrink: 0,
                cursor: "col-resize",
                touchAction: "none",
                position: "relative",
                outline: "none",
                "&::after": {
                    content: '""',
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: 4,
                    width: "1px",
                    bgcolor: "divider",
                },
                "&:hover::after, &:focus-visible::after": {
                    left: 3,
                    width: "3px",
                    bgcolor: "primary.main",
                },
            }}
        />
        <Box sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "auto" }}>
            {detail}
        </Box>
    </Box>;
}
