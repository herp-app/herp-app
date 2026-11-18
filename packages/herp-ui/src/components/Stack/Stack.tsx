import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./Stack.module.css";

/**
 * @file herp-ui Stack: a flex column or row with token spacing between its children, the counterpart
 * of MUI's Stack with the same prop names (`direction`, `spacing`, `alignItems`, `justifyContent`,
 * `flexWrap`, `component`). `spacing` takes MUI's units on herp's scale (1 = 8px, so `spacing={2}`
 * reads as before) and becomes a CSS `gap`, so wrapped rows keep their spacing too. No `sx`, no
 * outer margin; anything beyond this is a class in the caller's CSS Module.
 */

/** Steps of the spacing scale in MUI units: 0.5 = 4px, 1 = 8px, 1.5 = 12px, 2 = 16px, 3 = 24px, 4 = 32px. */
export type StackSpacing = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4;

/** Elements Stack can render as. */
export type StackElement =
    | "div" | "span" | "section" | "header" | "footer" | "nav" | "main" | "aside"
    | "ul" | "ol" | "li" | "form" | "fieldset" | "dl";

export interface StackProps extends React.HTMLAttributes<HTMLElement> {
    /** Main axis; default `column`. */
    direction?: "column" | "row" | "column-reverse" | "row-reverse";
    /** Gap between children in MUI units on the herp scale; default 0. */
    spacing?: StackSpacing;
    /** Cross-axis alignment; default `stretch`. */
    alignItems?: "stretch" | "flex-start" | "center" | "flex-end" | "baseline";
    /** Main-axis distribution; default `flex-start`. */
    justifyContent?: "flex-start" | "center" | "flex-end" | "space-between" | "space-around" | "space-evenly";
    /** Let children wrap onto further lines; default `nowrap`. */
    flexWrap?: "nowrap" | "wrap";
    /** The element to render; default `div`. */
    component?: StackElement;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

/** Spacing step → the suffix of its `--herp-space-*` token ("1.5" → "1-5"). */
function spacingKey(spacing: StackSpacing): string {
    return String(spacing).replace(".", "-");
}

export const Stack = React.forwardRef<HTMLElement, StackProps>(function Stack(props, ref) {
    const {
        direction = "column",
        spacing = 0,
        alignItems,
        justifyContent,
        flexWrap,
        component = "div",
        className,
        children,
        ...elementProps
    } = props;

    return React.createElement(
        component,
        {
            ref,
            className: cx(styles.root, className),
            "data-direction": direction,
            "data-spacing": spacing === 0 ? undefined : spacingKey(spacing),
            "data-align": alignItems,
            "data-justify": justifyContent,
            "data-wrap": flexWrap === "wrap" ? "" : undefined,
            ...elementProps,
        },
        children,
    );
});

Stack.displayName = "Stack";
