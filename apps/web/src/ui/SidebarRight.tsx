import type { CSSProperties } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { sidebarRightWidthAtom, setSidebarRightWidthAtom } from "../app/AppContext";
import { useT } from "../components/translation/Translation";
import ResizeHandle from "./resizeHandle/ResizeHandle";
import styles from "./SidebarRight.module.css";

/**
 * @file A page with a sidebar on its right (the designers, the assets): the page scrolls on the left,
 * the sidebar keeps its width per `id` and is resized on its left edge with the app's shared
 * `ResizeHandle`. The sidebar scrolls in an inner box, so the handle is not clipped and stays in
 * place while the sidebar scrolls. Plain elements with a CSS module (no MUI drawer): a closed sidebar
 * takes no room.
 */

type Props = {
    sidebar: React.ReactNode;
    children: React.ReactNode;
    open: boolean;
    id: string;
};

export default function SidebarRight(props: Props) {
    const { sidebar, children, open, id } = props;
    const t = useT();
    const sidebarRightWidth = useAtomValue(sidebarRightWidthAtom);
    const drawerWidth = sidebarRightWidth[id] ? sidebarRightWidth[id] : 350;
    const setSidebarWidth = useSetAtom(setSidebarRightWidthAtom);

    return (
        <div className={styles.root}>
            <div className={styles.page}>{children}</div>
            {open && (
                <aside className={styles.sidebar} style={{ "--sidebar-width": `${drawerWidth}px` } as CSSProperties}>
                    <ResizeHandle
                        edge="left"
                        width={drawerWidth}
                        label={t("Resize sidebar")}
                        onChange={(width) => setSidebarWidth({ key: id, width })}
                    />
                    <div className={styles.scroll}>{sidebar}</div>
                </aside>
            )}
        </div>
    );
}
