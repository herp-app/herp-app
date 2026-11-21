import * as React from "react";
import { Stack, Text } from "../src";
import styles from "./Tile.module.css";

/**
 * @file Building blocks of the gallery sections, built from herp-ui's own Text and Stack:
 * `TileGroup` (a titled group inside a section), `TileGrid` (a responsive grid of tiles) and `Tile`
 * (one state of a component, captioned with the state's name in the caption style, with an optional
 * note below, e.g. a controlled value).
 */

export interface TileGroupProps {
    /** Group heading, e.g. "Sizes". */
    title: string;
    children: React.ReactNode;
}

export function TileGroup({ title, children }: TileGroupProps) {
    return (
        <Stack spacing={1.5}>
            <Text variant="bodyStrong" component="h3" color="text">{title}</Text>
            {children}
        </Stack>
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
            <Text variant="caption" component="figcaption" color="muted">{name}</Text>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">{children}</Stack>
            {note !== undefined && <Text variant="caption" color="muted" className={styles.note}>{note}</Text>}
        </figure>
    );
}
