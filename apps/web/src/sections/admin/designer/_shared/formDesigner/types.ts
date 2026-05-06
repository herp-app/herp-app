import type { IPlacedElement } from '../ElementPlacer';

export interface PlacedField extends IPlacedElement {
    /** Hid of the entity field (or embedded layout) this placement references. */
    fieldHid: string;
}

export interface EmbeddedLayout {
    _hid: string;
    name: string;
    label: string;
    bundle: string;
}

/** Embedded-layout hid prefix from the backend (`LayoutEmbedded.<id>`). Used
 *  to distinguish embedded placements from regular field placements at render
 *  time without a separate flag. */
export const EMBEDDED_HID_PREFIX = 'LayoutEmbedded.';

export function isEmbeddedHid(hid: string | undefined): boolean {
    return !!hid && hid.startsWith(EMBEDDED_HID_PREFIX);
}
