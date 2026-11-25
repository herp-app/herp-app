/**
 * @file The workflow canvas's starting view (designer, 2026-11-20): the workflow fitted into the
 * canvas, but never above 100 % (a two-node workflow is not blown up) and never below 60 % (a long
 * workflow stays readable). What still does not fit starts at its left (and top) end, where the
 * trigger is, and is panned from there; what fits is centred.
 */

/** Smallest zoom of the starting view; the zoom buttons go further out. */
export const START_MIN_ZOOM = 0.6;
/** Largest zoom of the starting view. */
export const START_MAX_ZOOM = 1;
/** Room between the canvas edge and the workflow, in screen pixels. */
const PADDING = 40;

type Rect = { x: number; y: number; width: number; height: number };

/** The viewport (`x`, `y` translation, `zoom`) that shows `bounds` in a canvas of `width` × `height`. */
export function initialViewport(bounds: Rect, width: number, height: number): { x: number; y: number; zoom: number } {
    const fitZoom = Math.min(
        width / Math.max(bounds.width + 2 * PADDING, 1),
        height / Math.max(bounds.height + 2 * PADDING, 1),
    );
    const zoom = Math.min(START_MAX_ZOOM, Math.max(START_MIN_ZOOM, fitZoom));
    const place = (start: number, size: number, available: number) => (size * zoom <= available - 2 * PADDING
        ? (available - size * zoom) / 2 - start * zoom
        : PADDING - start * zoom);
    return {
        x: place(bounds.x, bounds.width, width),
        y: place(bounds.y, bounds.height, height),
        zoom,
    };
}
