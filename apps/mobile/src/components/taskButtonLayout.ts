import type { MobileTaskButton, MobileTaskButtonColor } from "herp-types/mobile";
import { textColorOn } from "../theme/colors";
import { toVectorIconName } from "../theme/icons";

/**
 * @file Pure layout of workflow task buttons drawn by the shell (the page's floating task bar and
 * the scanner's custom buttons): the palette colour of a button as the page's dark theme shows it,
 * filled versus outlined look, the icon glyph, how the buttons split into rows, and where the bar
 * sits over an open keyboard. No React Native import.
 */

/** The page's dark MUI palette (`herpDark`): primary and secondary of herp, the MUI dark defaults otherwise. */
export const TASK_BUTTON_PALETTE: Readonly<Record<MobileTaskButtonColor, string>> = Object.freeze({
    primary: "#73BBDC",
    secondary: "#328DC5",
    error: "#F44336",
    warning: "#FFA726",
    success: "#66BB6A",
    info: "#29B6F6",
});

/** Most buttons side by side in one row. */
export const TASK_BAR_ROW_MAX = 2;

/** How one button is drawn: filled in its colour (the main action) or outlined with a coloured label. */
export interface ITaskButtonLook {
    filled: boolean;
    /** The palette colour: the fill of a filled button, the label of an outlined one. */
    color: string;
    /** Label and icon colour. */
    text: string;
}

/** The look of a button: the main action filled, every other one outlined; without colour the primary tint. */
export function taskButtonLook(button: Pick<MobileTaskButton, "color" | "primary">): ITaskButtonLook {
    const color = TASK_BUTTON_PALETTE[button.color ?? "primary"];
    return button.primary === true
        ? { filled: true, color, text: textColorOn(color) }
        : { filled: false, color, text: color };
}

/** The `MaterialIcons` glyph of a button's Material icon name; undefined when the set has none. */
export function taskButtonIcon<G extends string>(icon: string | undefined, glyphMap: Readonly<Partial<Record<G, number | string>>>): G | undefined {
    if (icon === undefined) return undefined;
    const candidate = toVectorIconName(icon);
    return Object.prototype.hasOwnProperty.call(glyphMap, candidate) ? candidate as G : undefined;
}

/**
 * The buttons in rows, in their configured order. Up to two share one row with the main action on
 * the right; with more, the other buttons pair up and the main action gets the full-width bottom
 * row, closest to the thumb. An odd button out takes a row of its own.
 */
export function taskBarRows<B extends Pick<MobileTaskButton, "primary">>(buttons: ReadonlyArray<B>): B[][] {
    if (buttons.length === 0) return [];
    const main = buttons.find((button) => button.primary === true);
    const others = buttons.filter((button) => button !== main);
    if (buttons.length <= TASK_BAR_ROW_MAX) return [main ? [...others, main] : [...others]];
    const rows: B[][] = [];
    for (let index = 0; index < others.length; index += TASK_BAR_ROW_MAX) {
        rows.push(others.slice(index, index + TASK_BAR_ROW_MAX));
    }
    if (main) rows.push([main]);
    return rows;
}

/**
 * How far an open keyboard reaches into a view, in points: the view's bottom edge in window
 * coordinates minus the keyboard's top edge. 0 when the keyboard is closed (`keyboardTop`
 * undefined) or the window already shrank above it.
 */
export function keyboardOverlap(viewBottom: number, keyboardTop: number | undefined): number {
    if (keyboardTop === undefined || !Number.isFinite(keyboardTop) || !Number.isFinite(viewBottom)) return 0;
    return Math.max(0, Math.round(viewBottom - keyboardTop));
}

/**
 * The bar's bottom padding: above the keyboard only the gap, otherwise clear of the home indicator
 * the page extends under (`safeAreaBottom`, 0 where the page already ends above it).
 */
export function taskBarBottomPadding(overlap: number, safeAreaBottom: number, gap: number): number {
    return overlap > 0 ? gap : Math.max(safeAreaBottom, gap);
}
