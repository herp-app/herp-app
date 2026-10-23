/**
 * @file Lengths for an e-mail: the block model measures in mm (and type in
 * pt), mail clients in px — and Outlook reads only px in places.
 */

/** CSS px per mm: 96 px to the inch, 25.4 mm to the inch. */
const PX_PER_MM = 96 / 25.4;

/** CSS px per pt: 96 px and 72 pt to the inch. */
const PX_PER_PT = 4 / 3;

export function mmToPx(mm: number): number {
    return Math.round(mm * PX_PER_MM);
}

export function ptToPx(pt: number): number {
    return Math.round(pt * PX_PER_PT);
}
