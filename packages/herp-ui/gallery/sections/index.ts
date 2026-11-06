import type { ComponentType } from "react";
import { IconSection } from "./IconSection";
import { LayoutSection } from "./LayoutSection";
import { TextFieldSection } from "./TextFieldSection";
import { TextSection } from "./TextSection";
import { TokensSection } from "./TokensSection";

/**
 * @file Registry of the gallery sections, in display order; the toolbar links and both theme panes
 * are built from it.
 *
 * Adding a component to the gallery = one new section file in this folder plus one line in
 * `GALLERY_SECTIONS` below. A section is a component without props that shows every state of its
 * herp-ui component in `TileGroup` / `TileGrid` / `Tile` (../Tile.tsx), imports herp-ui only from
 * its public entry (`../../src`), and sets no element ids (side by side renders it twice).
 */

export interface GallerySection {
    /** Anchor id of the section, kebab-case, unique. */
    readonly id: string;
    /** Heading and toolbar link text, usually the component name. */
    readonly title: string;
    readonly component: ComponentType;
}

export const GALLERY_SECTIONS: ReadonlyArray<GallerySection> = [
    { id: "tokens", title: "Tokens", component: TokensSection },
    { id: "text", title: "Text", component: TextSection },
    { id: "layout", title: "Stack & Grid", component: LayoutSection },
    { id: "text-field", title: "TextField", component: TextFieldSection },
    { id: "icon", title: "Icon", component: IconSection },
];
