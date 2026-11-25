import type { ReactElement, ReactNode } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { setSidebarRightWidthAtom, sidebarRightWidthAtom } from "../../../../../app/AppContext";
import ResizeHandle from "../../../../../ui/resizeHandle/ResizeHandle";
import { useT } from "../../../../../components/translation/Translation";
import styles from "./DesignerPalettePanel.module.css";

/**
 * @file The left panel of a designer (layout, form, display, dashboard) that holds its palette of
 * elements and fields: as wide as the person drags it with the app's shared resize handle on its right
 * edge (or its arrow keys), between {@link PALETTE_MIN_WIDTH} and {@link PALETTE_MAX_WIDTH}, kept per
 * designer (designer, 2026-11-25), so the canvas and the settings sidebar keep room on a small screen.
 * The panel scrolls in an inner box, so the handle on its edge is not clipped.
 */

export const PALETTE_MIN_WIDTH = 160;
export const PALETTE_MAX_WIDTH = 480;

/** Storage key of the palette's width beside the sidebars' widths. */
const widthKey = (id: string) => `designerPalette:${id}`;

type Props = {
    /** The designer the width is kept for. */
    id: string;
    /** Width until the person drags it (px). */
    defaultWidth: number;
    children: ReactNode;
};

export default function DesignerPalettePanel({ id, defaultWidth, children }: Props): ReactElement {
    const t = useT();
    const widths = useAtomValue(sidebarRightWidthAtom);
    const setWidth = useSetAtom(setSidebarRightWidthAtom);
    const width = widths[widthKey(id)] ?? defaultWidth;
    return (
        <div className={styles.panel} style={{ width }} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.body}>{children}</div>
            <ResizeHandle
                edge="right"
                width={width}
                label={t("Resize the element list")}
                onChange={(next) => setWidth({ key: widthKey(id), width: Math.min(PALETTE_MAX_WIDTH, Math.max(PALETTE_MIN_WIDTH, Math.round(next))) })}
            />
        </div>
    );
}
