import * as React from "react";
import styles from "./Tile.module.css";

/**
 * @file Building blocks of the gallery sections: `TileGroup` (a titled group inside a section),
 * `TileGrid` (a responsive grid of tiles) and `Tile` (one state of a component, captioned with the
 * state's name in the caption text style, with an optional note below, e.g. a controlled value).
 */

export interface TileGroupProps {
    /** Group heading, e.g. "Sizes". */
    title: string;
    children: React.ReactNode;
}

export function TileGroup({ title, children }: TileGroupProps) {
    return (
        <div className={styles.group}>
            <h3 className={styles.groupTitle}>{title}</h3>
            {children}
        </div>
    );
}

export interface TileGridProps {
    /** `regular` fits a form field per tile, `narrow` small things such as icons. */
    width?: "regular" | "narrow";
    children: React.ReactNode;
}

export function TileGrid({ width = "regular", children }: TileGridProps) {
    return <div className={styles.grid} data-width={width}>{children}</div>;
}

export interface TileProps {
    /** The state shown, e.g. "Disabled"; rendered as the tile caption. */
    name: string;
    /** Small print below the component, e.g. the current value of a controlled example. */
    note?: React.ReactNode;
    children: React.ReactNode;
}

export function Tile({ name, note, children }: TileProps) {
    return (
        <figure className={styles.tile}>
            <figcaption className={styles.caption}>{name}</figcaption>
            <div className={styles.body}>{children}</div>
            {note !== undefined && <p className={styles.note}>{note}</p>}
        </figure>
    );
}
