import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./Grid.module.css";

/**
 * @file herp-ui Grid: the 12-column grid, the counterpart of MUI's Grid (v5) with the same props:
 * `container` makes a grid, `item` with `xs` / `sm` / `md` / `lg` / `xl` spans columns from that
 * breakpoint up (MUI's breakpoints 600 / 900 / 1200 / 1536px), and `spacing` takes MUI units on the
 * herp scale. Built on CSS Grid and `gap` instead of MUI's negative margins, so the outer edges carry
 * no gutter. A Grid can be container and item at once for nested grids. No `sx`, no outer margin.
 */

/** Columns an item spans, out of 12. */
export type GridSpan = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/** Gap steps in MUI units: 0.5 = 4px, 1 = 8px, 1.5 = 12px, 2 = 16px, 3 = 24px, 4 = 32px. */
export type GridSpacing = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4;

/** Elements Grid can render as. */
export type GridElement = "div" | "section" | "ul" | "ol" | "li" | "form" | "dl";

export interface GridProps extends React.HTMLAttributes<HTMLElement> {
    /** Lays its children out on 12 columns. */
    container?: boolean;
    /** Takes part in the parent grid's columns (spans from `xs` … `xl`). */
    item?: boolean;
    /** Gap between the items of a container, in MUI units on the herp scale; default 0. */
    spacing?: GridSpacing;
    /** Columns spanned from 0px; default 12 (the full row). */
    xs?: GridSpan;
    /** Columns spanned from 600px; default: the next smaller breakpoint's span. */
    sm?: GridSpan;
    /** Columns spanned from 900px. */
    md?: GridSpan;
    /** Columns spanned from 1200px. */
    lg?: GridSpan;
    /** Columns spanned from 1536px. */
    xl?: GridSpan;
    /** The element to render; default `div`. */
    component?: GridElement;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

type SpanVariables = Partial<Record<"--herp-grid-xs" | "--herp-grid-sm" | "--herp-grid-md" | "--herp-grid-lg" | "--herp-grid-xl", number>>;

export const Grid = React.forwardRef<HTMLElement, GridProps>(function Grid(props, ref) {
    const {
        container = false,
        item = false,
        spacing = 0,
        xs,
        sm,
        md,
        lg,
        xl,
        component = "div",
        className,
        style,
        children,
        ...elementProps
    } = props;

    // The spans travel as custom properties; the CSS falls back from each breakpoint to the next smaller.
    const spans: SpanVariables = {};
    if (xs !== undefined) spans["--herp-grid-xs"] = xs;
    if (sm !== undefined) spans["--herp-grid-sm"] = sm;
    if (md !== undefined) spans["--herp-grid-md"] = md;
    if (lg !== undefined) spans["--herp-grid-lg"] = lg;
    if (xl !== undefined) spans["--herp-grid-xl"] = xl;
    const hasSpans = Object.keys(spans).length > 0;

    return React.createElement(
        component,
        {
            ref,
            className: cx(container && styles.container, item && styles.item, className),
            "data-spacing": container && spacing !== 0 ? String(spacing).replace(".", "-") : undefined,
            style: hasSpans ? { ...style, ...(spans as React.CSSProperties) } : style,
            ...elementProps,
        },
        children,
    );
});

Grid.displayName = "Grid";
