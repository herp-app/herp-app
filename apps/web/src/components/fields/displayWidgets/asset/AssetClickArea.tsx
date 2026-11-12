import type { ReactNode, SyntheticEvent } from "react";
import styles from "./AssetClickArea.module.css";

/**
 * @file Click boundary around asset tiles and their viewer: a click or double-click on a tile, or
 * inside the opened viewer (a portal, whose events still bubble through the React tree), stays
 * with the picture and never reaches a surrounding row. In a list a double-click on the picture
 * would otherwise also open the record and unmount the viewer at once.
 */

const stop = (event: SyntheticEvent) => event.stopPropagation();

export default function AssetClickArea({ children }: { children: ReactNode }) {
    return <div className={styles.root} onClick={stop} onDoubleClick={stop}>{children}</div>;
}
