import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./Text.module.css";

/**
 * @file herp-ui Text: typography, the counterpart of MUI's Typography. It accepts the six herp text
 * styles (title, heading, body, bodyStrong, label, caption) and, so configurations keep working, every
 * MUI variant name the yml uses (h1–h6, subtitle1/2, body1/2, button, caption, overline), each mapped
 * onto one of the six styles. The element follows MUI's variant mapping unless `component` names one;
 * an unknown variant (a typo in a configuration) renders a plain <span>, as in MUI.
 * The root has no margin; `color` takes herp role names instead of MUI palette paths.
 */

/** The six herp text styles (tokens `--herp-text-<style>-*`). */
export type TextStyle = "title" | "heading" | "body" | "bodyStrong" | "label" | "caption";

/** MUI variant names that configurations and app code already use. */
export type TextLegacyVariant =
    | "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
    | "subtitle1" | "subtitle2"
    | "body1" | "body2"
    | "button" | "overline";

/** A herp text style, a MUI variant name, or `inherit` (the surrounding font). */
export type TextVariant = TextStyle | TextLegacyVariant | "inherit";

/** Elements Text can render as. */
export type TextElement =
    | "p" | "span" | "div"
    | "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
    | "label" | "legend" | "strong" | "em" | "small"
    | "dt" | "dd" | "li" | "figcaption" | "caption";

/** Text colours as herp roles; `inherit` (the default) keeps the surrounding colour. */
export type TextColor = "inherit" | "text" | "muted" | "disabled" | "primary" | "error" | "warning" | "success";

/** Which of the six styles each variant uses (decided by the designer, 2026-11-06). */
export const TEXT_VARIANT_STYLES: Readonly<Record<Exclude<TextVariant, "inherit">, TextStyle>> = {
    title: "title",
    heading: "heading",
    body: "body",
    bodyStrong: "bodyStrong",
    label: "label",
    caption: "caption",
    h1: "title",
    h2: "title",
    h3: "title",
    h4: "title",
    h5: "heading",
    h6: "heading",
    subtitle1: "bodyStrong",
    subtitle2: "bodyStrong",
    button: "bodyStrong",
    body1: "body",
    body2: "body",
    overline: "label",
};

/** The element per variant when `component` is not set: MUI's default variant mapping. */
const DEFAULT_ELEMENTS: Readonly<Record<TextVariant, TextElement>> = {
    title: "h1",
    heading: "h2",
    body: "p",
    bodyStrong: "p",
    label: "span",
    caption: "span",
    h1: "h1",
    h2: "h2",
    h3: "h3",
    h4: "h4",
    h5: "h5",
    h6: "h6",
    subtitle1: "h6",
    subtitle2: "h6",
    body1: "p",
    body2: "p",
    button: "span",
    overline: "span",
    inherit: "p",
};

export interface TextProps extends Omit<React.HTMLAttributes<HTMLElement>, "color"> {
    /** Text style or MUI variant name; default `body1` (the body style), as in MUI. */
    variant?: TextVariant;
    /** The element to render; default from the variant (MUI's mapping, e.g. `h5` → `<h5>`, `body2` → `<p>`). */
    component?: TextElement;
    /** Text colour as a herp role; default `inherit`. */
    color?: TextColor;
    /** One line, cut off with an ellipsis. */
    noWrap?: boolean;
    /** Text alignment; default `inherit`. */
    align?: "inherit" | "left" | "center" | "right" | "justify";
    /** Only for `component="label"`: the id of the control it labels. */
    htmlFor?: string;
    /** Class on the root element (layout only; the root has no margin). */
    className?: string;
}

export const Text = React.forwardRef<HTMLElement, TextProps>(function Text(props, ref) {
    const {
        variant = "body1",
        component,
        color = "inherit",
        noWrap = false,
        align = "inherit",
        className,
        children,
        ...elementProps
    } = props;

    // A variant from a configuration may be misspelled: like MUI, an unknown one renders a plain
    // <span> without a style (own keys only, so "constructor" is unknown too).
    const known = Object.hasOwn(DEFAULT_ELEMENTS, variant);
    const style = variant !== "inherit" && Object.hasOwn(TEXT_VARIANT_STYLES, variant)
        ? TEXT_VARIANT_STYLES[variant as Exclude<TextVariant, "inherit">]
        : undefined;

    return React.createElement(
        component ?? (known ? DEFAULT_ELEMENTS[variant] : "span"),
        {
            ref,
            className: cx(styles.root, className),
            "data-style": style,
            "data-color": color === "inherit" ? undefined : color,
            "data-no-wrap": noWrap ? "" : undefined,
            "data-align": align === "inherit" ? undefined : align,
            ...elementProps,
        },
        children,
    );
});

Text.displayName = "Text";
